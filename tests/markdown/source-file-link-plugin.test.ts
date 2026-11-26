import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, describe, it, type TestContext } from 'node:test';
import { type MarkdownRenderer, createMarkdownRenderer, disposeMdItInstance } from 'vitepress';
import { sourceFileLinkPlugin } from '../../src/markdown/source-file-link-plugin.ts';
import type { SourceFileLinkSettings } from '../../src/markdown/source-file-link-settings.ts';
import { APP_DIRECTORY } from '../../src/work-directory/work-directories.ts';
import { captureLogs } from '../helpers/capture-logs.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

const BASE_URL = 'https://bitbucket.org/my-workspace/my-repository/src/0123abcd/';

/**
 * プラグインに渡す設定。VitePress は markdown-it のインスタンスを 1 つだけ作って使い回すので、
 * プラグインは 1 回だけ入れ、テストごとにこの設定の中身を差し替える
 */
const settings: SourceFileLinkSettings = { repository_directory: '/', documents_directory: '/', source_file_base_url: null };

let renderer: Promise<MarkdownRenderer> | null = null;

// ファイルのすべてのテストが終わったら、構文の強調表示（Shiki）を閉じる。閉じないと、プロセスが終わらないため
after(() => disposeMdItInstance());

describe('sourceFileLinkPlugin', () => {
  it('公開するフォルダの外のファイルへのリンクを、リポジトリのファイルを表示する URL にする', async (context) => {
    useRepository(context, BASE_URL);
    const html = await render('[注文](../../src/order/create.ts)\n', 'api/index.md');
    assert.match(html, /href="https:\/\/bitbucket\.org\/my-workspace\/my-repository\/src\/0123abcd\/src\/order\/create\.ts"/);
    // 外部リンクとして、別のタブで開く
    assert.match(html, /target="_blank"/);
  });

  it('?query と #fragment は URL の後ろにそのまま付ける。フォルダへのリンクも書き換える', async (context) => {
    useRepository(context, BASE_URL);
    assert.match(await render('[行](../src/order/create.ts#lines-10)\n', 'index.md'), /\/src\/order\/create\.ts#lines-10"/);
    assert.match(await render('[フォルダ](../src/order/)\n', 'index.md'), /0123abcd\/src\/order"/);
  });

  it('日本語や空白を含むパスは、URL のパスとしてエンコードする', async (context) => {
    const repository = useRepository(context, BASE_URL);
    writeFiles(repository, { '設計 メモ.txt': '' });
    assert.match(await render('[メモ](<../設計 メモ.txt>)\n', 'index.md'), /0123abcd\/%E8%A8%AD%E8%A8%88%20%E3%83%A1%E3%83%A2\.txt"/);
  });

  it('公開するフォルダの中、リポジトリの外、存在しないファイル、外部や絶対パスのリンクは書き換えない', async (context) => {
    useRepository(context, BASE_URL);
    for (const href of ['guide.md', '../documents/guide.md', '../../outside.md', '../src/missing.ts', 'https://example.com/', '/guide', '#heading']) {
      const html = await render(`[リンク](${href})\n`, 'index.md');
      assert.doesNotMatch(html, /bitbucket\.org/, href);
    }
  });

  it('git_service がなければ、警告を出し、リンクを外して文字だけを出す', async (context) => {
    useRepository(context, null);
    const logs = captureLogs(context);
    const html = await render('前の[注文 API](../src/order/create.ts)後ろ\n', 'index.md');
    assert.equal(html, '<p>前の注文 API後ろ</p>\n');
    // 同じ md を何度 HTML にしても、警告は 1 回だけ
    await render('前の[注文 API](../src/order/create.ts)後ろ\n', 'index.md');
    assert.deepEqual(logs, [
      '[docs-press] 警告: documents/index.md: 公開するフォルダの外のファイルへのリンク（src/order/create.ts）は、' +
        'options に git_service がないので、リンクにせず文字だけを出します',
    ]);
  });
});

/**
 * 一時フォルダにリポジトリ（documents/ と src/order/create.ts）を作り、設定をそこに向ける
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param baseUrl 設定の source_file_base_url に入れる値。なければ null
 * @returns リポジトリのルートの絶対パス
 */
function useRepository(
  context: TestContext,
  baseUrl: string | null,
): string
{
  // リポジトリの外のファイル（outside.md）も置けるよう、一時フォルダの中のフォルダをリポジトリにする
  const temporaryDirectory = createTemporaryDirectory(context);
  writeFiles(temporaryDirectory, { 'outside.md': '' });
  const repository = join(temporaryDirectory, 'repository');
  writeFiles(repository, { 'documents/guide.md': '', 'documents/api/index.md': '', 'src/order/create.ts': '' });
  settings.repository_directory = repository;
  settings.documents_directory = join(repository, 'documents');
  settings.source_file_base_url = baseUrl;
  return repository;
}

/**
 * sourceFileLinkPlugin を入れた描画器で、md を HTML にする。
 *
 * @param text md の中身
 * @param relativePath md の、公開するフォルダからの相対パス
 */
async function render(
  text: string,
  relativePath: string,
): Promise<string>
{
  renderer ??= createMarkdownRenderer(APP_DIRECTORY, {
    config: (markdown) => {
      markdown.use(sourceFileLinkPlugin, settings);
    },
  });
  return (await renderer).render(text, { relativePath });
}
