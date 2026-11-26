import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderMarkdown } from '../helpers/markdown-renderer.ts';

describe('escapeVueTemplatePlugin', () => {
  it('地の文とインラインコードの「{」を文字参照にする（{{ }} を Vue の式として評価させない）', async () => {
    assert.equal(await renderMarkdown('注文 {{ orderId }} を返す\n'), '<p>注文 &#123;&#123; orderId }} を返す</p>\n');
    assert.equal(await renderMarkdown('`{{ 1 + 1 }}`\n'), '<p><code>&#123;&#123; 1 + 1 }}</code></p>\n');
  });

  it('HTML のタグとして知られていない名前のタグは、文字として出す', async () => {
    assert.equal(await renderMarkdown('ID は <OrderId> で返す\n'), '<p>ID は &lt;OrderId&gt; で返す</p>\n');
    assert.equal(await renderMarkdown('要素は <order> と </order>\n'), '<p>要素は &lt;order&gt; と &lt;/order&gt;</p>\n');
  });

  // VitePress は、行の先頭のタグ（コンポーネント）で始まる段落を <p> で囲まないので、文字にしたあとも <p> がない
  it('行の先頭が HTML でない小文字のタグの段落も、<p> で囲む', { todo: '<p> で囲まれず、段落の余白が付かない' }, async () => {
    assert.equal(await renderMarkdown('<order> と </order>\n'), '<p>&lt;order&gt; と &lt;/order&gt;</p>\n');
  });

  it('行の先頭が HTML でないタグのブロックは、段落の文字として出す', async () => {
    assert.equal(await renderMarkdown('<OrderId>\n'), '<p>&lt;OrderId&gt;</p>\n');
  });

  it('HTML のタグとコメントは、HTML のまま出す', async () => {
    assert.equal(await renderMarkdown('改行<br>する\n'), '<p>改行<br>する</p>\n');
    assert.equal(
      await renderMarkdown('<details>\n<summary>詳細</summary>\n\n本文\n\n</details>\n'),
      '<details>\n<summary>詳細</summary>\n<p>本文</p>\n</details>\n',
    );
    assert.equal(await renderMarkdown('<!-- コメント -->\n'), '<!-- コメント -->\n');
  });

  it('HTML の中の {{ }} も文字にし、HTML でない名前のタグは文字にする', async () => {
    assert.equal(
      await renderMarkdown('<div>\n{{ value }} <Details>\n</div>\n'),
      '<div>\n&#123;&#123; value }} &lt;Details&gt;\n</div>\n',
    );
  });

  it('ページの <script> と <style> のブロックは変えない', async () => {
    const script = '<script setup>\nconst value = { a: 1 };\n</script>\n';
    assert.equal(await renderMarkdown(script), script);
    const style = '<style>\n.page { color: red; }\n</style>\n';
    assert.equal(await renderMarkdown(style), style);
  });

  it('コードブロックの中は変えない（VitePress が v-pre を付ける）', async () => {
    const html = await renderMarkdown('```text\n{{ orderId }} <OrderId>\n```\n');
    assert.doesNotMatch(html, /&#123;/);
    assert.match(html, /v-pre/);
  });
});
