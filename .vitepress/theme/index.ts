// docs-press のテーマ。VitePress の標準テーマに、図（Mermaid と D2）を描画するコンポーネントを足す。
// md の ```mermaid と ```d2 は、src/markdown/diagram-fence-plugin.ts がこれらのコンポーネントに置き換える。
// 本文の選択したテキストに付けるコメント（comments/）と、# が指す見出しの位置を保つ部品（anchor-scroll/）も足す。
// レイアウトの調整（スクロールバーの領域、本文の幅、ヘッダーの並び、ページの下の位置）は layout.css にある。
import { h } from 'vue';
import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import { AnchorScrollKeeper } from './anchor-scroll/anchor-scroll-keeper.ts';
import { ReviewComments } from './comments/review-comments.ts';
import { ReviewCommentsHeaderButton } from './comments/review-comments-header-button.ts';
import './comments/review-comments.css';
import { createDiagramComponent } from './diagrams/diagram-component.ts';
import { renderD2 } from './diagrams/d2-renderer.ts';
import { renderMermaid } from './diagrams/mermaid-renderer.ts';
import './diagrams/diagram.css';
import './layout.css';

export default {
  extends: DefaultTheme,
  /**
   * VitePress の既定のレイアウトに、コメントのヘッダーのボタンとパネル、# が指す見出しの位置を保つ部品を足して描画する。
   */
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'nav-bar-content-after': () => h(ReviewCommentsHeaderButton),
      'layout-bottom': () => [h(ReviewComments), h(AnchorScrollKeeper)],
    });
  },
  /**
   * md の中で使う図のコンポーネント（MermaidDiagram と D2Diagram）を登録する。
   *
   * @param { app } VitePress が渡すアプリの情報（コンポーネントを登録する Vue のアプリ）
   */
  enhanceApp(
    { app },
  )
  {
    app.component('MermaidDiagram', createDiagramComponent('MermaidDiagram', renderMermaid));
    app.component('D2Diagram', createDiagramComponent('D2Diagram', renderD2));
  },
} satisfies Theme;
