import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderMarkdown } from '../helpers/markdown-renderer.ts';

describe('ATTRS_OPTIONS', () => {
  it('行の末尾の {...} を属性にせず、書いたとおりの文字として出す', async () => {
    assert.equal(await renderMarkdown('項目 {...}\n'), '<p>項目 &#123;...}</p>\n');
    assert.equal(await renderMarkdown('設定 {a=1 b}\n'), '<p>設定 &#123;a=1 b}</p>\n');
    assert.equal(await renderMarkdown('- 項目 {foo bar}\n'), '<ul>\n<li>項目 &#123;foo bar}</li>\n</ul>\n');
  });

  // 属性にすると同じ名前の属性が 2 つになり、Vue のテンプレートとしてビルドが失敗するもの
  it('属性として成り立たない {...} も、文字として出す', async () => {
    assert.equal(await renderMarkdown('計算 {1 + 1}\n'), '<p>計算 &#123;1 + 1}</p>\n');
  });

  it('見出しの末尾の {...} も、見出しの文字と id に含める', async () => {
    const html = await renderMarkdown('## 見出し {orderId}\n');
    assert.match(html, /<h2 id="見出し-orderid" tabindex="-1">見出し &#123;orderId} /);
  });
});
