import assert from 'node:assert/strict';
import { mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { listWatchTargets, watchDocumentTree } from '../../src/documents/watch-document-tree.ts';
import { captureLogs } from '../helpers/capture-logs.ts';
import { changeDirectory, createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('listWatchTargets', () => {
  it('公開するフォルダそのものと、たどってよいシンボリックリンクのリンク先（リンク先の中のリンクも）を一覧する', (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(repository, { 'README.md': '# README\n', 'shared/common.md': '# 共通\n', 'nested/page.md': '# 入れ子\n' });
    symlinkSync(join('..', 'README.md'), join(documents, 'readme.md'));
    symlinkSync(join('..', 'shared'), join(documents, 'shared'));
    symlinkSync(join('..', 'nested'), join(repository, 'shared', 'nested'));
    const targets = listWatchTargets(documents).map(({ relativePath, target, isDirectory }) =>
      [relativePath.split(sep).join('/'), target, isDirectory]).sort();
    assert.deepEqual(targets, [
      ['', documents, true],
      ['readme.md', join(repository, 'README.md'), false],
      ['shared', join(repository, 'shared'), true],
      ['shared/nested', join(repository, 'nested'), true],
    ]);
  });

  it('たどらないシンボリックリンクと、公開しない名前のフォルダの中のリンクは一覧しない（警告も出さない）', (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n', 'api/order.md': '# 注文\n' });
    writeFiles(repository, { 'shared/common.md': '# 共通\n' });
    const outside = createTemporaryDirectory(context);
    symlinkSync(outside, join(documents, 'outside'));
    symlinkSync('missing', join(documents, 'missing'));
    symlinkSync('..', join(documents, 'api', 'parent'));
    mkdirSync(join(documents, '_wip'));
    symlinkSync(join('..', '..', 'shared'), join(documents, '_wip', 'shared'));
    const logs = captureLogs(context);
    assert.deepEqual(listWatchTargets(documents).map(({ relativePath }) => relativePath), ['']);
    assert.deepEqual(logs, []);
  });

  it('互いを指すシンボリックリンクがあっても終わる', (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n' });
    mkdirSync(join(repository, 'a'));
    mkdirSync(join(repository, 'b'));
    symlinkSync(join('..', 'b'), join(repository, 'a', 'to-b'));
    symlinkSync(join('..', 'a'), join(repository, 'b', 'to-a'));
    symlinkSync(join('..', 'a'), join(documents, 'a'));
    const relativePaths = listWatchTargets(documents).map(({ relativePath }) => relativePath.split(sep).join('/'));
    assert.deepEqual(relativePaths.sort(), ['', 'a', 'a/to-b', 'a/to-b/to-a']);
  });
});

describe('watchDocumentTree', () => {
  it('シンボリックリンクの先のフォルダの中の変更を、リンクを通したパスで知らせる', async (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(repository, { 'green/rank/ranking.md': '# ランキング\n' });
    symlinkSync(join('..', 'green'), join(documents, 'green'));
    const changes = startWatching(context, documents);
    writeFileSync(join(repository, 'green', 'rank', 'ranking.md'), '# ランキング（更新）\n');
    await waitFor(() => changes.has(join('green', 'rank', 'ranking.md')));
  });

  it('公開するフォルダの中の、ふつうのファイルの変更も知らせる', async (context) => {
    const { documents } = createRepository(context, { 'index.md': '# トップ\n' });
    const changes = startWatching(context, documents);
    writeFileSync(join(documents, 'index.md'), '# トップ（更新）\n');
    await waitFor(() => changes.has('index.md'));
  });

  it('シンボリックリンクの先のファイルが、置き換えで保存されても知らせる', async (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(repository, { 'README.md': '# README\n' });
    symlinkSync(join('..', 'README.md'), join(documents, 'readme.md'));
    const changes = startWatching(context, documents);
    // 一時ファイルに書いてから置き換えるエディタの保存
    writeFileSync(join(repository, 'README.md.tmp'), '# README（更新）\n');
    renameSync(join(repository, 'README.md.tmp'), join(repository, 'README.md'));
    await waitFor(() => changes.has('readme.md'));
    changes.clear();
    writeFileSync(join(repository, 'README.md'), '# README（再更新）\n');
    await waitFor(() => changes.has('readme.md'));
  });

  it('監視を始めた後に作られたシンボリックリンクの先も監視する', async (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(repository, { 'shared/common.md': '# 共通\n' });
    const changes = startWatching(context, documents);
    symlinkSync(join('..', 'shared'), join(documents, 'shared'));
    await waitFor(() => changes.has('shared'));
    // 探し直すのを待ってから変える
    await delay(300);
    writeFileSync(join(repository, 'shared', 'common.md'), '# 共通（更新）\n');
    await waitFor(() => changes.has(join('shared', 'common.md')));
  });

  it('シンボリックリンクを消したら、リンク先の変更は知らせない', async (context) => {
    const { repository, documents } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(repository, { 'shared/common.md': '# 共通\n' });
    symlinkSync(join('..', 'shared'), join(documents, 'shared'));
    const changes = startWatching(context, documents);
    rmSync(join(documents, 'shared'));
    await waitFor(() => changes.has('shared'));
    await delay(300);
    changes.clear();
    writeFileSync(join(repository, 'shared', 'common.md'), '# 共通（更新）\n');
    await delay(300);
    assert.equal(changes.has(join('shared', 'common.md')), false);
  });
});

/**
 * 導入先のリポジトリ（カレントディレクトリ）と、その中の公開するフォルダ（documents）を作る
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param files 公開するフォルダからの相対パスと、ファイルの中身
 */
function createRepository(
  context: TestContext,
  files: Record<string, string>,
): {
  repository: string;
  documents: string;
}
{
  const repository = createTemporaryDirectory(context);
  const documents = join(repository, 'documents');
  writeFiles(documents, files);
  changeDirectory(context, repository);
  return { repository, documents };
}

/**
 * 監視を始め、知らされたパスを集める。テストの終わりに監視を止める
 *
 * @param context テストの context（終わりに監視を止めるため）
 * @param documents 公開するフォルダのパス
 * @returns 知らされたパスの集合
 */
function startWatching(
  context: TestContext,
  documents: string,
): Set<string>
{
  const changes = new Set<string>();
  const watcher = watchDocumentTree(documents, (relativePath) => changes.add(relativePath));
  context.after(() => watcher.close());
  return changes;
}

/**
 * 条件が満たされるまで待つ。時間内に満たされなければ失敗する
 *
 * @param condition 待つ条件
 */
async function waitFor(
  condition: () => boolean,
): Promise<void>
{
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) {
      assert.fail('時間内に変更が知らされませんでした');
    }
    await delay(20);
  }
}

/**
 * 指定した時間だけ待つ
 *
 * @param milliseconds 待つ時間
 */
function delay(
  milliseconds: number,
): Promise<void>
{
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
