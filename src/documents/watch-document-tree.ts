// 公開するフォルダを、シンボリックリンクの先まで含めて監視する（dev で、変更されたファイルを作業フォルダに反映するため）。
//
// fs.watch の recursive は、シンボリックリンクをたどらない。そのため、たどってよいシンボリックリンク（copyDocuments がコピーするもの）を探し、
// リンク先ごとにも監視する。リンク先の中の変更は、公開するフォルダからの相対パス（リンクを通したパス）に直して知らせる。
// シンボリックリンクやフォルダが増えたり消えたりしたときは、監視する先を探し直す。
import { type FSWatcher, lstatSync, readdirSync, statSync, watch } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { followableLinkTarget, isExcludedPath } from './copy-documents.ts';

/**
 * 変更の通知が続いたとき、監視する先を探し直すまでの待ち時間
 */
const RESCAN_DELAY_MILLISECONDS = 100;

/**
 * 監視する先。公開するフォルダそのものか、その中のたどってよいシンボリックリンクのリンク先
 */
interface WatchTarget {
  /**
   * 公開するフォルダからの、シンボリックリンクの相対パス。公開するフォルダそのものなら ''
   */
  relativePath: string;
  /**
   * 監視する実体のパス（シンボリックリンクならリンク先）
   */
  target: string;
  /**
   * リンク先がフォルダなら true、ファイルなら false
   */
  isDirectory: boolean;
}

/**
 * 公開するフォルダを、シンボリックリンクの先まで含めて監視する。
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param onChange 変更があったときに呼ぶ関数。公開するフォルダからの相対パスを渡す（同じパスで何度も呼ぶことがある）
 * @returns 監視を止める close
 */
export function watchDocumentTree(
  documentsDirectory: string,
  onChange: (relativePath: string) => void,
): { close(): void }
{
  // 監視している先。キーは WatchTarget の relativePath と target をつないだもの（リンク先が変わったら作り直すため）
  const watchers = new Map<string, FSWatcher>();
  let rescanTimer: NodeJS.Timeout | null = null;
  let closed = false;

  /**
   * 監視する先を探し直し、増えた先を監視し、なくなった先の監視を止める。
   */
  function rescan(): void {
    rescanTimer = null;
    if (closed) {
      return;
    }
    const targets = new Map(listWatchTargets(documentsDirectory).map((target) => [watchKey(target), target]));
    for (const [key, watcher] of watchers) {
      if (!targets.has(key)) {
        watcher.close();
        watchers.delete(key);
      }
    }
    for (const [key, target] of targets) {
      if (!watchers.has(key)) {
        const watcher = startWatching(target, key);
        if (watcher !== null) {
          watchers.set(key, watcher);
        }
      }
    }
  }

  /**
   * 1 つの先の監視を始める。
   *
   * @param target 監視する先
   * @param key watchers のキー
   * @returns 監視。始められなかった（直前に消えた等）なら null
   */
  function startWatching(
    target: WatchTarget,
    key: string,
  ): FSWatcher | null
  {
    let watcher: FSWatcher;
    try {
      // リンク先がファイルなら、置き換えて保存するエディタでも通知が途切れないよう、それを含むフォルダを監視して名前で絞る
      watcher = target.isDirectory
        ? watch(target.target, { recursive: true }, (_event, fileName) => {
          if (fileName !== null) {
            notify(join(target.relativePath, fileName));
          }
        })
        : watch(dirname(target.target), (_event, fileName) => {
          if (fileName === basename(target.target)) {
            notify(target.relativePath);
          }
        });
    } catch {
      return null;
    }
    // 監視している先が消えたときなど。監視を止め、探し直しで必要なら作り直す
    watcher.on('error', () => {
      watcher.close();
      watchers.delete(key);
      scheduleRescan();
    });
    return watcher;
  }

  /**
   * 変更を知らせる。シンボリックリンクやフォルダが増えたり消えたりした可能性があれば、監視する先を探し直す。
   *
   * @param relativePath 公開するフォルダからの相対パス
   */
  function notify(
    relativePath: string,
  ): void
  {
    onChange(relativePath);
    if (mayChangeWatchTargets(join(documentsDirectory, relativePath))) {
      scheduleRescan();
    }
  }

  /**
   * 続けて来る通知をまとめてから、監視する先を探し直す。
   */
  function scheduleRescan(): void {
    if (rescanTimer !== null) {
      clearTimeout(rescanTimer);
    }
    rescanTimer = setTimeout(rescan, RESCAN_DELAY_MILLISECONDS);
  }

  rescan();
  return {
    close(): void {
      closed = true;
      if (rescanTimer !== null) {
        clearTimeout(rescanTimer);
      }
      for (const watcher of watchers.values()) {
        watcher.close();
      }
      watchers.clear();
    },
  };
}

/**
 * 監視する先を一覧する。公開するフォルダそのものと、その中（たどったリンク先の中も含む）のたどってよいシンボリックリンクのリンク先。
 * 公開しない名前（「_」か「.」で始まる）のファイルとフォルダの中は探さない。
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 */
export function listWatchTargets(
  documentsDirectory: string,
): WatchTarget[]
{
  const targets: WatchTarget[] = [{ relativePath: '', target: documentsDirectory, isDirectory: true }];
  // たどったリンク先。別々のリンクが互いを指していても、終わるようにする
  const visited = new Set<string>();

  /**
   * フォルダの中のシンボリックリンクを探す。
   *
   * @param directory 探すフォルダの実体のパス
   * @param relativePath 公開するフォルダからの、directory の相対パス（リンクを通したパス）
   */
  function search(
    directory: string,
    relativePath: string,
  ): void
  {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const entryRelativePath = join(relativePath, entry.name);
      if (isExcludedPath(entryRelativePath)) {
        continue;
      }
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        const target = followableLinkTarget(path);
        if (target === null) {
          continue;
        }
        const isDirectory = statSync(target).isDirectory();
        targets.push({ relativePath: entryRelativePath, target, isDirectory });
        if (isDirectory && !visited.has(target)) {
          visited.add(target);
          search(target, entryRelativePath);
        }
      } else if (entry.isDirectory()) {
        search(path, entryRelativePath);
      }
    }
  }

  search(documentsDirectory, '');
  return targets;
}

/**
 * 監視する先のキー。
 *
 * @param target 監視する先
 */
function watchKey(
  target: WatchTarget,
): string
{
  return `${target.relativePath}\0${target.target}`;
}

/**
 * 変更されたパスが、監視する先を変える可能性があるか（シンボリックリンクかフォルダか、消えた）。ふつうのファイルの変更なら false
 *
 * @param path 変更されたパス
 */
function mayChangeWatchTargets(
  path: string,
): boolean
{
  try {
    const stat = lstatSync(path);
    return stat.isSymbolicLink() || stat.isDirectory();
  } catch {
    return true;
  }
}
