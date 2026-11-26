// コメントの部品のあいだで共有する状態。
// パネル（review-comments.ts）はページの下に、ヘッダーのボタン（review-comments-header-button.ts）はヘッダーに描画されるので、
// 親子の関係がない。ヘッダーのボタンからパネルを開けるよう、開閉とタブの状態をここに置く。
//
// 値を変えるのはブラウザで描画してから（onMounted 以降）だけなので、SSR（Server Side Rendering）の描画は常に初期値になる。
import { reactive } from 'vue';

/**
 * パネルのタブ。page は開いているページのコメント、all はコメントのあるページの一覧
 */
export type PanelTab = 'page' | 'all';

export interface ReviewCommentsState {
  /**
   * 開いているページに本文があるか（本文のないページでは、コメントの部品を出さない）
   */
  hasContent: boolean;
  /**
   * サイト全体のコメントの数
   */
  totalCount: number;
  isPanelOpen: boolean;
  activeTab: PanelTab;
}

export const reviewCommentsState = reactive<ReviewCommentsState>({
  hasContent: false,
  totalCount: 0,
  isPanelOpen: false,
  activeTab: 'page',
});
