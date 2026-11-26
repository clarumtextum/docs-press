// ヘッダーに出す、サイト全体のコメントの数のボタン。
// クリックすると、パネル（review-comments.ts）を「全ページ」のタブで開く。そのタブで開いているときは閉じる。
import { defineComponent, h } from 'vue';
import { reviewCommentsState } from './review-comments-state.ts';

export const ReviewCommentsHeaderButton = defineComponent({
  name: 'ReviewCommentsHeaderButton',
  /**
   * ヘッダーのボタンの状態を用意し、描画する関数を返す。
   */
  setup() {
    const state = reviewCommentsState;

    /**
     * 全ページのコメントのパネルを開く。すでに全ページのタブで開いていれば閉じる。
     */
    function toggle(): void {
      if (state.isPanelOpen && state.activeTab === 'all') {
        state.isPanelOpen = false;
        return;
      }
      state.isPanelOpen = true;
      state.activeTab = 'all';
    }

    return () => {
      if (!state.hasContent) {
        return null;
      }
      const isActive = state.isPanelOpen && state.activeTab === 'all';
      return h(
        'button',
        {
          class: ['review-comments-header-button', { 'review-comments-header-button-active': isActive }],
          type: 'button',
          title: 'コメントのあるページの一覧',
          'aria-label': `サイト全体のコメント ${state.totalCount} 件`,
          'aria-pressed': isActive,
          onClick: toggle,
        },
        [h('span', { class: 'review-comments-header-label' }, 'コメント'), h('span', { class: 'review-comments-badge' }, String(state.totalCount))],
      );
    };
  },
});
