// VitePress の markdown-it に、.vitepress/config.ts と同じ attrs の設定とプラグインを入れたもの。
// VitePress は markdown-it のインスタンスを 1 つだけ作って使い回すので、テストのファイルごとに 1 回だけ作る
// （テストのファイルは別々のプロセスで実行される）。
import { after } from 'node:test';
import { type MarkdownRenderer, createMarkdownRenderer, disposeMdItInstance } from 'vitepress';
import { ATTRS_OPTIONS } from '../../src/markdown/attrs-options.ts';
import { diagramFencePlugin } from '../../src/markdown/diagram-fence-plugin.ts';
import { escapeVueTemplatePlugin } from '../../src/markdown/escape-vue-template-plugin.ts';
import { APP_DIRECTORY } from '../../src/work-directory/work-directories.ts';

let renderer: Promise<MarkdownRenderer> | null = null;

// ファイルのすべてのテストが終わったら、構文の強調表示（Shiki）を閉じる。閉じないと、プロセスが終わらないため
after(() => disposeMdItInstance());

/**
 * md を HTML にする。
 *
 * @param text md の中身
 */
export async function renderMarkdown(
  text: string,
): Promise<string>
{
  renderer ??= createRenderer();
  return (await renderer).render(text);
}

/**
 * docs-press の markdown-it のプラグインを入れた、VitePress の md の描画器を作る。
 */
function createRenderer(): Promise<MarkdownRenderer> {
  return createMarkdownRenderer(APP_DIRECTORY, {
    attrs: ATTRS_OPTIONS,
    config: (markdown) => {
      markdown.use(diagramFencePlugin);
      markdown.use(escapeVueTemplatePlugin);
    },
  });
}
