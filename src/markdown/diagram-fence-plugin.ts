// markdown-it のプラグイン。```mermaid と ```d2 のコードブロックを、ブラウザで図を描画する Vue のコンポーネントに置き換える。
// コンポーネントは .vitepress/theme/index.ts で登録している。
import type { MarkdownRenderer } from 'vitepress';

/**
 * コードブロックの言語と、それを描画するコンポーネントの名前
 */
const DIAGRAM_COMPONENTS: Record<string, string> = {
  mermaid: 'MermaidDiagram',
  d2: 'D2Diagram',
};

/**
 * VitePress の markdown.config から使う。
 *
 * 図のソースは encodeURIComponent してから属性に入れる。そのまま入れると、ソースの中の `{{ }}`（Mermaid の六角形など）や
 * `<` を Vue がテンプレートとして解釈するため。
 *
 * @param markdown VitePress の markdown-it
 */
export function diagramFencePlugin(
  markdown: MarkdownRenderer,
): void
{
  const defaultFence = markdown.renderer.rules.fence;
  markdown.renderer.rules.fence = (tokens, index, options, environment, renderer) => {
    const token = tokens[index] ?? null;
    const language = token?.info.trim().split(/\s+/)[0] ?? '';
    const componentName = DIAGRAM_COMPONENTS[language] ?? null;
    if (token === null || componentName === null) {
      return defaultFence?.(tokens, index, options, environment, renderer) ?? '';
    }
    return `<${componentName} source="${encodeURIComponent(token.content)}"></${componentName}>\n`;
  };
}
