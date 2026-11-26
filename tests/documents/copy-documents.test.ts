import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { copyDocuments, isExcludedPath, syncDocumentPath } from '../../src/documents/copy-documents.ts';
import { captureLogs } from '../helpers/capture-logs.ts';
import { changeDirectory, createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('copyDocuments', () => {
  it('公開するフォルダの中身をコピーする。名前が「_」か「.」で始まるファイルとフォルダはコピーしない', (context) => {
    const { documents, work } = createRepository(context, {
      'index.md': '# トップ\n',
      'api/order.md': '# 注文\n',
      'img/system.svg': '<svg/>',
      '_draft.md': '# 下書き\n',
      '_wip/plan.md': '# 計画\n',
      '.hidden.md': '# 隠し\n',
      'api/_private/secret.md': '# 秘密\n',
      'api/.git/config': '',
    });
    copyDocuments(documents, work);
    assert.deepEqual(listFiles(work), ['api/order.md', 'img/system.svg', 'index.md']);
  });

  it('コピーする前に、コピー先を空にする', (context) => {
    const { documents, work } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(work, { 'old.md': '# 古いページ\n' });
    copyDocuments(documents, work);
    assert.deepEqual(listFiles(work), ['index.md']);
  });

  it('コピーした md の front matter を直す（元の md は変えない）', (context) => {
    const { documents, work } = createRepository(context, { 'page.md': '---\ntitle: [閉じていない\n---\n# 本文\n' });
    const logs = captureLogs(context);
    copyDocuments(documents, work);
    assert.equal(readFileSync(join(work, 'page.md'), 'utf8'), '# 本文\n');
    assert.equal(readFileSync(join(documents, 'page.md'), 'utf8'), '---\ntitle: [閉じていない\n---\n# 本文\n');
    // 警告には、元の md のカレントディレクトリからの相対パスを出す
    assert.match(logs[0] ?? '', /documents\/page\.md: front matter を/);
  });

  it('リポジトリの中を指すシンボリックリンクは、リンク先の中身をコピーする', (context) => {
    const { repository, documents, work } = createRepository(context, { 'index.md': '# トップ\n' });
    writeFiles(repository, { 'README.md': '# README\n', 'shared/common.md': '# 共通\n' });
    symlinkSync(join('..', 'README.md'), join(documents, 'readme.md'));
    symlinkSync(join(repository, 'shared'), join(documents, 'shared'));
    copyDocuments(documents, work);
    assert.deepEqual(listFiles(work), ['index.md', 'readme.md', 'shared/common.md']);
    assert.equal(readFileSync(join(work, 'readme.md'), 'utf8'), '# README\n');
  });

  it('たどらないシンボリックリンクは、警告を出してコピーしない', (context) => {
    const { documents, work } = createRepository(context, { 'index.md': '# トップ\n', 'api/order.md': '# 注文\n' });
    const outside = createTemporaryDirectory(context);
    writeFiles(outside, { 'outside.md': '# 外\n' });
    symlinkSync(join(outside, 'outside.md'), join(documents, 'outside.md'));
    symlinkSync('missing.md', join(documents, 'missing.md'));
    symlinkSync('..', join(documents, 'api', 'parent'));
    symlinkSync('.', join(documents, 'api', 'self'));
    const logs = captureLogs(context);
    copyDocuments(documents, work);
    assert.deepEqual(listFiles(work), ['api/order.md', 'index.md']);
    assert.deepEqual(logs.toSorted(), [
      '[docs-press] 警告: シンボリックリンクのリンク先がないので、公開しません: documents/missing.md',
      '[docs-press] 警告: リポジトリの外を指すシンボリックリンクは、公開しません: documents/outside.md',
      '[docs-press] 警告: 自分自身か上の階層のフォルダを指すシンボリックリンクは、公開しません: documents/api/parent',
      '[docs-press] 警告: 自分自身か上の階層のフォルダを指すシンボリックリンクは、公開しません: documents/api/self',
    ]);
  });
});

describe('syncDocumentPath', () => {
  it('追加・変更されたファイルをコピーする（front matter も直す）', (context) => {
    const { documents, work } = createRepository(context, { 'index.md': '# トップ\n' });
    copyDocuments(documents, work);
    writeFiles(documents, { 'api/order.md': '---\ntitle: 2026\n---\n# 注文\n' });
    syncDocumentPath(documents, work, join('api', 'order.md'));
    assert.deepEqual(listFiles(work), ['api/order.md', 'index.md']);
    assert.match(readFileSync(join(work, 'api', 'order.md'), 'utf8'), /^---\ntitle: '2026'\n---\n/);
  });

  it('削除されたファイルとフォルダは、コピー先からも消す', (context) => {
    const { documents, work } = createRepository(context, { 'index.md': '# トップ\n', 'api/order.md': '# 注文\n' });
    copyDocuments(documents, work);
    rmSync(join(documents, 'api'), { recursive: true });
    syncDocumentPath(documents, work, 'api');
    assert.deepEqual(listFiles(work), ['index.md']);
  });

  it('公開しないパスは、コピーせずにコピー先から消す', (context) => {
    const { documents, work } = createRepository(context, { 'index.md': '# トップ\n' });
    copyDocuments(documents, work);
    writeFiles(documents, { '_draft.md': '# 下書き\n' });
    writeFiles(work, { '_draft.md': '# 下書き\n' });
    syncDocumentPath(documents, work, '_draft.md');
    assert.equal(existsSync(join(work, '_draft.md')), false);
  });
});

describe('isExcludedPath', () => {
  it('途中のフォルダのどれかの名前が「_」か「.」で始まっていれば公開しない', () => {
    assert.equal(isExcludedPath(['api', 'order.md'].join(sep)), false);
    assert.equal(isExcludedPath('index.md'), false);
    assert.equal(isExcludedPath('_draft.md'), true);
    assert.equal(isExcludedPath(['api', '_private', 'secret.md'].join(sep)), true);
    assert.equal(isExcludedPath(['.git', 'config'].join(sep)), true);
    assert.equal(isExcludedPath(['api', 'order_history.md'].join(sep)), false);
  });
});

/**
 * 導入先のリポジトリ（カレントディレクトリ）と、その中の公開するフォルダ（documents）、コピー先を作る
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
  work: string;
}
{
  const repository = createTemporaryDirectory(context);
  const documents = join(repository, 'documents');
  writeFiles(documents, files);
  changeDirectory(context, repository);
  return { repository, documents, work: join(createTemporaryDirectory(context), 'documents') };
}

/**
 * フォルダの中のファイルを、相対パス（区切りは「/」）の名前順で返す
 *
 * @param directory 一覧するフォルダのパス
 */
function listFiles(
  directory: string,
): string[]
{
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length + 1).split(sep).join('/'))
    .sort();
}
