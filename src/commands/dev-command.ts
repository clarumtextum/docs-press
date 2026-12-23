// dev：VitePress の開発サーバーを起動し、公開するフォルダの変更を作業フォルダに反映し続ける。
//
// md の本文の変更は、作業フォルダに反映すれば VitePress がブラウザに反映する。サイトの構成（siteStructure）は
// VitePress の設定を読むときに作るので、それが変わったときは開発サーバーを作り直す。
// サイトの設定（_settings.yaml）の誤りは、起動するときは build と同じく止める。起動した後に誤りになったときは、
// エラーをログに出し、開発サーバーを作り直さずに前の状態のまま動かし続ける（直せば作り直す）。
import type { ViteDevServer } from 'vite';
import { createServer } from 'vitepress';
import { copyDocuments, syncDocumentPath } from '../documents/copy-documents.ts';
import { copySiteSettings } from '../documents/copy-site-settings.ts';
import { resolveDocumentsDirectory } from '../documents/resolve-documents-directory.ts';
import { watchDocumentTree } from '../documents/watch-document-tree.ts';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { createGitService } from '../git-service/git-service.ts';
import { logError, logInfo } from '../log/log.ts';
import { writeSourceFileLinkSettings } from '../markdown/source-file-link-settings.ts';
import { readOptionsFromStandardInput } from '../options/read-options.ts';
import { buildNavigation } from '../site/build-navigation.ts';
import { SITE_SETTINGS_FILE, readSiteSettings } from '../site/read-site-settings.ts';
import { readSiteTitle } from '../site/read-site-title.ts';
import {
  APP_DIRECTORY,
  WORK_DOCUMENTS_DIRECTORY,
  WORK_SITE_SETTINGS_FILE,
  WORK_SOURCE_FILE_LINK_SETTINGS_FILE,
} from '../work-directory/work-directories.ts';

/**
 * 保存のときに続けて起きる変更の通知を、まとめて反映するまでの待ち時間
 */
const SYNC_DELAY_MILLISECONDS = 100;

/**
 * dev コマンド。公開するフォルダを作業フォルダにコピーして開発サーバーを起動し、公開するフォルダの変更を反映し続ける。
 *
 * @param port 開発サーバーのポート（コンテナの中で待ち受ける番号）
 */
export async function runDevCommand(
  port: number,
): Promise<void>
{
  const options = readOptionsFromStandardInput();
  const documentsDirectory = resolveDocumentsDirectory(options.documents_directory);
  copyDocuments(documentsDirectory, WORK_DOCUMENTS_DIRECTORY);
  copySiteSettings(documentsDirectory, WORK_SITE_SETTINGS_FILE);
  writeSourceFileLinkSettings(WORK_SOURCE_FILE_LINK_SETTINGS_FILE, documentsDirectory, createGitService(options.git_service));
  // サイトの設定の誤りは、開発サーバーを起動する前に知らせる
  const structure = siteStructure();

  const devServer = createDevServer(port);
  await devServer.start();
  watchDocuments(documentsDirectory, structure, () => devServer.restart());
}

/**
 * 開発サーバーを起動・作り直しする。作り直しが重ならないよう、順番に実行する
 *
 * @param port 開発サーバーのポート番号
 */
function createDevServer(
  port: number,
): {
  /**
   * 開発サーバーを起動する。
   */
  start(): Promise<void>;
  /**
   * 開発サーバーを作り直す。
   */
  restart(): Promise<void>;
}
{
  let server: ViteDevServer | null = null;
  let queue = Promise.resolve();

  /**
   * 開発サーバーを起動する。
   */
  async function start(): Promise<void> {
    // VitePress の設定（.vitepress/config.ts とそれが読むファイル）が変わったときも、VitePress がこの関数で作り直す
    server = await createServer(APP_DIRECTORY, { host: '0.0.0.0', port, strictPort: true }, restart);
    await server.listen();
  }

  /**
   * 開発サーバーを閉じて起動し直す。前の作り直しが終わってから行う。
   */
  function restart(): Promise<void> {
    queue = queue.then(async () => {
      logInfo('サイトの構成が変わったので、開発サーバーを作り直します');
      await server?.close();
      await start();
    });
    return queue;
  }

  return { start, restart };
}

/**
 * 公開するフォルダの変更を作業フォルダに反映し、サイトの構成（siteStructure）が変わったら onStructureChange を呼ぶ。
 * シンボリックリンクの先の変更も反映する（watchDocumentTree）
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param initialStructure 起動したときの siteStructure()
 * @param onStructureChange サイトの構成が変わったときに呼ぶ関数
 */
function watchDocuments(
  documentsDirectory: string,
  initialStructure: string,
  onStructureChange: () => Promise<void>,
): { close(): void }
{
  const changedPaths = new Set<string>();
  let timer: NodeJS.Timeout | null = null;
  let structure = initialStructure;

  /**
   * たまった変更のパスを作業フォルダに反映し、サイトの構成が変わっていれば onStructureChange を呼ぶ。
   */
  function sync(): void {
    timer = null;
    for (const relativePath of changedPaths) {
      if (relativePath === SITE_SETTINGS_FILE) {
        copySiteSettings(documentsDirectory, WORK_SITE_SETTINGS_FILE);
      } else {
        syncDocumentPath(documentsDirectory, WORK_DOCUMENTS_DIRECTORY, relativePath);
      }
    }
    changedPaths.clear();
    const newStructure = siteStructureOrNull();
    if (newStructure !== null && newStructure !== structure) {
      structure = newStructure;
      void onStructureChange();
    }
  }

  return watchDocumentTree(documentsDirectory, (relativePath) => {
    changedPaths.add(relativePath);
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(sync, SYNC_DELAY_MILLISECONDS);
  });
}

/**
 * 開発サーバーを作り直すかどうかを決めるための、サイトの構成。VitePress の設定（.vitepress/config.ts）が作業フォルダから読んで作る値。
 * config.ts で作業フォルダから読む値を増やしたら、ここにも加える
 */
function siteStructure(): string {
  const siteSettings = readSiteSettings(WORK_SITE_SETTINGS_FILE);
  const navigation = buildNavigation(WORK_DOCUMENTS_DIRECTORY, siteSettings.navigation.items);
  // サイトの設定は全体を含める（項目を増やしても、ここを直さずに済むように）
  return JSON.stringify({ title: readSiteTitle(WORK_DOCUMENTS_DIRECTORY), navigation, siteSettings });
}

/**
 * 起動した後の siteStructure()。サイトの設定に誤りがあれば、ログに出して null を返す（開発サーバーは作り直さない）
 */
function siteStructureOrNull(): string | null {
  try {
    return siteStructure();
  } catch (error) {
    if (!(error instanceof DocsPressError)) {
      throw error;
    }
    logError(`${error.message}（直すまで、サイトの構成は前の状態のままです）`);
    return null;
  }
}
