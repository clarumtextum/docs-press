import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderMarkdown } from '../helpers/markdown-renderer.ts';

describe('diagramFencePlugin', () => {
  it('```mermaid と ```d2 を、図を描画するコンポーネントにする', async () => {
    assert.equal(
      await renderMarkdown('```mermaid\ngraph TD\n  A --> B\n```\n'),
      `<MermaidDiagram source="${encodeURIComponent('graph TD\n  A --> B\n')}"></MermaidDiagram>\n`,
    );
    assert.equal(
      await renderMarkdown('```d2\nx -> y\n```\n'),
      `<D2Diagram source="${encodeURIComponent('x -> y\n')}"></D2Diagram>\n`,
    );
  });

  it('言語のあとの指定（```mermaid {title} など）は無視する', async () => {
    assert.match(await renderMarkdown('```mermaid title\ngraph TD\n```\n'), /^<MermaidDiagram source="/);
  });

  it('ソースは encodeURIComponent して属性に入れる（Vue が {{ }} や < をテンプレートとして解釈しないように）', async () => {
    const html = await renderMarkdown('```mermaid\ngraph TD\n  A{{"六角形"}} --> B["<b>太字</b>"]\n```\n');
    const source = /source="([^"]*)"/.exec(html)?.[1] ?? '';
    assert.doesNotMatch(source, /[{}<>"]/);
    assert.equal(decodeURIComponent(source), 'graph TD\n  A{{"六角形"}} --> B["<b>太字</b>"]\n');
  });

  it('ほかの言語のコードブロックは、VitePress の既定のまま（v-pre を付けて強調表示する）', async () => {
    const html = await renderMarkdown('```ts\nconst value = 1;\n```\n');
    assert.match(html, /<div class="language-ts vp-adaptive-theme">/);
    assert.match(html, /v-pre/);
    assert.doesNotMatch(html, /MermaidDiagram|D2Diagram/);
  });
});
