// 本文の選択したテキストにコメントを付けるコンポーネント。
//
// - 本文の文字列を選択すると「コメント」のボタンを出し、右のパネルで本文を入力して保存する。
// - コメントはブラウザの localStorage に保存する（サーバーには送らない）。他の人には、Markdown か JSON でダウンロードして共有する。
// - 印は CSS Custom Highlight API で付ける。本文の DOM を書き換えないので、Vue の描画や図のコンポーネントとぶつからない。
//   この API がないブラウザでは印だけが出ない（コメントの追加、一覧、ダウンロードは使える）。
// - 本文を修正して、選択した文字列がなくなったコメントは、「該当箇所が見つかりません」と出して残す。
// - どのページにいくつコメントがあるかは、左のサイドバーの項目の横（sidebar-comment-counts.ts）と、パネルの「全ページ」のタブに出す。
//   サイト全体の数はヘッダー（review-comments-header-button.ts）に出す。パネルの開閉とタブは review-comments-state.ts で共有する。
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { onContentUpdated, useData, useRouter, withBase, type DefaultTheme } from 'vitepress';
import { formatCommentsAsJson, formatCommentsAsMarkdown } from '../../../src/comments/comment-export.ts';
import { addComment, commentStorageKey, readComments, removeComment, type ReviewComment } from '../../../src/comments/comment-storage.ts';
import { countCommentsByPage } from '../../../src/comments/comment-summary.ts';
import { pageUrlPath } from '../../../src/comments/page-path.ts';
import { collectPageTitles } from '../../../src/comments/page-titles.ts';
import { createTextAnchor, findTextAnchor, type TextAnchor } from '../../../src/comments/text-anchor.ts';
import { offsetsToRange, rangeToOffsets, readContentText } from './content-text.ts';
import { reviewCommentsState, type PanelTab } from './review-comments-state.ts';
import { applySidebarCommentCounts, observeSidebar } from './sidebar-comment-counts.ts';

const CONTENT_SELECTOR = '.vp-doc';
const COMMENT_ID_ATTRIBUTE = 'data-comment-id';
const HIGHLIGHT_NAME = 'review-comment';
const ACTIVE_HIGHLIGHT_NAME = 'review-comment-active';
/**
 * クリックしてもコメントを開かない要素（本来の操作を優先する）
 */
const INTERACTIVE_SELECTORS = [
  'a[href]',
  'button',
  'summary',
  'input',
  'textarea',
  'select',
];
/**
 * 選択の操作が落ち着いてからボタンを出すまでの時間（ミリ秒）
 */
const SELECTION_DEBOUNCE_MILLISECONDS = 150;
const SELECTION_BUTTON_HEIGHT = 36;
const SELECTION_BUTTON_MARGIN = 8;
const SELECTION_BUTTON_WIDTH = 96;

/**
 * 選択したテキスト（これからコメントを付ける箇所）
 */
interface CommentTarget {
  anchor: TextAnchor;
  range: Range;
}

/**
 * 開いているページのコメントと、本文の中の箇所
 */
interface LocatedComment {
  comment: ReviewComment;
  /**
   * 該当箇所が本文になければ null
   */
  range: Range | null;
  start: number;
}

interface ButtonPosition {
  top: number;
  left: number;
}

export const ReviewComments = defineComponent({
  name: 'ReviewComments',
  /**
   * コメントの状態とイベントの処理を用意し、選択のボタン・パネルを描画する関数を返す。
   */
  setup() {
    const { page, site, theme } = useData<DefaultTheme.Config>();
    const router = useRouter();
    const state = reviewCommentsState;
    const comments = ref<ReviewComment[]>([]);
    const locatedComments = shallowRef<LocatedComment[]>([]);
    const selectionTarget = shallowRef<CommentTarget | null>(null);
    const buttonPosition = ref<ButtonPosition | null>(null);
    const draftTarget = shallowRef<CommentTarget | null>(null);
    const draftBody = ref('');
    const activeCommentId = ref<string | null>(null);
    const errorMessage = ref<string | null>(null);
    const draftInput = ref<HTMLTextAreaElement | null>(null);
    const storageKey = computed(() => commentStorageKey(site.value.base));
    const countsByPage = computed(() => countCommentsByPage(comments.value));
    const pageTitles = computed(() => collectPageTitles(theme.value.sidebar, theme.value.nav));
    let selectionTimer: ReturnType<typeof setTimeout> | null = null;
    let stopObservingSidebar: (() => void) | null = null;

    /**
     * localStorage からコメントを読み直し、本文での位置・ハイライト・サイドバーの数を更新する。
     */
    function reload(): void {
      try {
        comments.value = readComments(window.localStorage, storageKey.value);
      } catch {
        // localStorage を使えないブラウザの設定のとき。書き込むときに利用者に知らせる
        comments.value = [];
      }
      state.totalCount = comments.value.length;
      locate();
      updateSidebar();
    }

    /**
     * サイドバーの各ページに、コメントの数を出す。
     */
    function updateSidebar(): void {
      applySidebarCommentCounts(countsByPage.value, site.value.base);
    }

    /**
     * パネルをこのページのタブにして、指定したページに移る。
     *
     * @param pagePath 移る先のページの md の相対パス
     */
    function openPage(
      pagePath: string,
    ): void
    {
      state.activeTab = 'page';
      void router.go(withBase(pageUrlPath(pagePath, site.value.cleanUrls === true)));
    }

    /**
     * 開いているページのコメントが、本文のどこにあるかを探してハイライトする。
     */
    function locate(): void {
      const root = document.querySelector(CONTENT_SELECTOR);
      state.hasContent = root !== null;
      if (root === null) {
        locatedComments.value = [];
        paint();
        return;
      }
      const content = readContentText(root);
      locatedComments.value = comments.value
        .filter((comment) => comment.pagePath === page.value.relativePath)
        .map((comment) => {
          const offsets = findTextAnchor(content.text, comment.anchor);
          return {
            comment,
            range: offsets === null ? null : offsetsToRange(content, offsets),
            start: offsets === null ? Number.POSITIVE_INFINITY : offsets.start,
          };
        })
        .toSorted((left, right) => left.start - right.start);
      paint();
    }

    /**
     * コメントの箇所と、選択中のコメント（入力中ならその対象）の箇所をハイライトする。
     */
    function paint(): void {
      if (!('highlights' in CSS)) {
        return;
      }
      const located = locatedComments.value.flatMap(({ range }) => (range === null ? [] : [range]));
      const activeRange =
        draftTarget.value === null
          ? (locatedComments.value.find(({ comment }) => comment.id === activeCommentId.value)?.range ?? null)
          : draftTarget.value.range;
      CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...located));
      const activeHighlight = new Highlight(...(activeRange === null ? [] : [activeRange]));
      activeHighlight.priority = 1;
      CSS.highlights.set(ACTIVE_HIGHLIGHT_NAME, activeHighlight);
    }

    /**
     * 選択している文字列を読み、コメントを付けるボタンの位置を決める。
     */
    function updateSelection(): void {
      selectionTarget.value = readSelectionTarget();
      buttonPosition.value = selectionTarget.value === null ? null : calculateButtonPosition(selectionTarget.value.range);
    }

    /**
     * 選択が変わったとき、少し待ってから選択を読み直す（選択の途中で何度も読まないため）。
     */
    function onSelectionChange(): void {
      clearSelectionTimer();
      selectionTimer = setTimeout(updateSelection, SELECTION_DEBOUNCE_MILLISECONDS);
    }

    /**
     * 選択を読み直すまでの待ちを止める。
     */
    function clearSelectionTimer(): void {
      if (selectionTimer !== null) {
        clearTimeout(selectionTimer);
        selectionTimer = null;
      }
    }

    /**
     * スクロールしたとき、コメントを付けるボタンを選択に合わせて動かす。
     */
    function onScroll(): void {
      if (selectionTarget.value !== null) {
        buttonPosition.value = calculateButtonPosition(selectionTarget.value.range);
      }
    }

    /**
     * 選択している文字列へのコメントの入力を始める。パネルを開き、入力欄にフォーカスを移す。
     */
    function startDraft(): void {
      draftTarget.value = selectionTarget.value;
      draftBody.value = '';
      activeCommentId.value = null;
      errorMessage.value = null;
      state.isPanelOpen = true;
      state.activeTab = 'page';
      window.getSelection()?.removeAllRanges();
      selectionTarget.value = null;
      buttonPosition.value = null;
      paint();
      void nextTick(() => draftInput.value?.focus());
    }

    /**
     * 入力中のコメントを捨てる。
     */
    function cancelDraft(): void {
      draftTarget.value = null;
      draftBody.value = '';
      paint();
    }

    /**
     * 入力中のコメントを localStorage に保存する。本文が空なら何もしない。
     */
    function saveDraft(): void {
      const body = draftBody.value.trim();
      if (draftTarget.value === null || body === '') {
        return;
      }
      const comment: ReviewComment = {
        id: createCommentId(),
        pagePath: page.value.relativePath,
        body,
        createdAt: new Date().toISOString(),
        anchor: draftTarget.value.anchor,
      };
      if (write((storage) => addComment(storage, storageKey.value, comment))) {
        draftTarget.value = null;
        draftBody.value = '';
        activeCommentId.value = comment.id;
        reload();
      }
    }

    /**
     * 確かめたうえで、コメントを localStorage から削除する。
     *
     * @param id 削除するコメントの id
     */
    function deleteComment(
      id: string,
    ): void
    {
      if (!window.confirm('このコメントを削除しますか？')) {
        return;
      }
      if (write((storage) => removeComment(storage, storageKey.value, id))) {
        reload();
      }
    }

    /**
     * localStorage に書き込む処理を行い、失敗したらパネルにエラーを出す。
     *
     * @param operation localStorage に書き込む処理
     * @returns 書き込めたかどうか。書き込めないときは、パネルにエラーを出す（入力中の本文は消さない）
     */
    function write(
      operation: (storage: Storage) => void,
    ): boolean
    {
      try {
        operation(window.localStorage);
        errorMessage.value = null;
        return true;
      } catch {
        errorMessage.value = 'コメントを保存できませんでした。ブラウザの設定か、localStorage の空き容量を確かめてください。';
        return false;
      }
    }

    /**
     * コメントを選択中にして、本文のその箇所までスクロールする。
     *
     * @param { comment, range } 移る先のコメントと、本文の中のその箇所（見つからなければ null）
     */
    function jumpToComment(
      { comment, range }: LocatedComment,
    ): void
    {
      activeCommentId.value = comment.id;
      paint();
      if (range !== null) {
        scrollToRange(range);
      }
    }

    /**
     * 本文のコメントの箇所をクリックしたとき、そのコメントを選択中にしてパネルを開き、一覧のその項目を見せる。
     *
     * @param event 本文のクリック
     */
    function onClick(
      event: MouseEvent,
    ): void
    {
      const target = event.target instanceof Element ? event.target : null;
      if (
        target === null ||
        target.closest(CONTENT_SELECTOR) === null ||
        target.closest(INTERACTIVE_SELECTORS.join(', ')) !== null ||
        window.getSelection()?.isCollapsed === false
      ) {
        return;
      }
      const clicked = locatedComments.value.find(({ range }) => range !== null && containsPoint(range, event.clientX, event.clientY)) ?? null;
      if (clicked === null) {
        return;
      }
      activeCommentId.value = clicked.comment.id;
      state.isPanelOpen = true;
      state.activeTab = 'page';
      paint();
      void nextTick(() => {
        document.querySelector(`[${COMMENT_ID_ATTRIBUTE}="${CSS.escape(clicked.comment.id)}"]`)?.scrollIntoView({ block: 'nearest' });
      });
    }

    /**
     * ほかのタブでコメントが変わったとき、コメントを読み直す。
     *
     * @param event ほかのタブでの localStorage の変更
     */
    function onStorage(
      event: StorageEvent,
    ): void
    {
      // event.key が null なのは、localStorage 全体が消されたとき
      if (event.key === storageKey.value || event.key === null) {
        reload();
      }
    }

    /**
     * サイト全体のコメントを、md か JSON のファイルとしてダウンロードさせる。
     *
     * @param extension ダウンロードするファイルの形式（md か json）
     */
    function download(
      extension: 'md' | 'json',
    ): void
    {
      const now = new Date();
      const exportedAt = now.toISOString();
      const text =
        extension === 'md'
          ? formatCommentsAsMarkdown(comments.value, exportedAt, formatLocalDateTime)
          : formatCommentsAsJson(comments.value, exportedAt);
      const type = extension === 'md' ? 'text/markdown' : 'application/json';
      saveFile(`docs-press-comments-${formatLocalDate(now)}.${extension}`, text, type);
    }

    onContentUpdated(reload);

    // ページを移ったら、前のページの選択と入力中の内容は捨てる
    watch(
      () => page.value.relativePath,
      () => {
        selectionTarget.value = null;
        buttonPosition.value = null;
        draftTarget.value = null;
        draftBody.value = '';
        activeCommentId.value = null;
      },
    );

    onMounted(() => {
      reload();
      document.addEventListener('selectionchange', onSelectionChange);
      document.addEventListener('click', onClick);
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('storage', onStorage);
      stopObservingSidebar = observeSidebar(updateSidebar);
    });

    onBeforeUnmount(() => {
      clearSelectionTimer();
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('click', onClick);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('storage', onStorage);
      stopObservingSidebar?.();
      state.hasContent = false;
      state.isPanelOpen = false;
      applySidebarCommentCounts(new Map(), site.value.base);
      if ('highlights' in CSS) {
        CSS.highlights.delete(HIGHLIGHT_NAME);
        CSS.highlights.delete(ACTIVE_HIGHLIGHT_NAME);
      }
    });

    return () => {
      if (!state.hasContent) {
        return null;
      }
      return [
        buttonPosition.value === null ? null : renderSelectionButton(buttonPosition.value, startDraft),
        state.isPanelOpen
          ? h('aside', { class: 'review-comments-panel', 'aria-label': 'コメント' }, [
              renderPanelHeader(
                state.activeTab,
                locatedComments.value.length,
                comments.value.length,
                (tab) => {
                  state.activeTab = tab;
                },
                download,
                () => {
                  state.isPanelOpen = false;
                },
              ),
              state.activeTab === 'all' ? renderPageList(countsByPage.value, pageTitles.value, page.value.relativePath, openPage) : null,
              state.activeTab === 'all' || errorMessage.value === null ? null : h('p', { class: 'review-comments-error', role: 'alert' }, errorMessage.value),
              state.activeTab === 'all' || draftTarget.value === null
                ? null
                : h('form', { class: 'review-comments-form', onSubmit: (event: Event) => (event.preventDefault(), saveDraft()) }, [
                    h('blockquote', { class: 'review-comments-quote' }, draftTarget.value.anchor.exact),
                    h('textarea', {
                      ref: draftInput,
                      class: 'review-comments-input',
                      rows: 4,
                      placeholder: 'コメントを入力',
                      'aria-label': 'コメントの本文',
                      value: draftBody.value,
                      onInput: (event: Event) => {
                        if (event.target instanceof HTMLTextAreaElement) {
                          draftBody.value = event.target.value;
                        }
                      },
                      onKeydown: (event: KeyboardEvent) => {
                        if (event.key === 'Escape' && !event.isComposing) {
                          cancelDraft();
                        }
                      },
                    }),
                    h('div', { class: 'review-comments-form-buttons' }, [
                      h('button', { class: 'review-comments-button', type: 'button', onClick: cancelDraft }, 'キャンセル'),
                      h('button', { class: 'review-comments-button review-comments-button-primary', type: 'submit', disabled: draftBody.value.trim() === '' }, '保存'),
                    ]),
                  ]),
              state.activeTab === 'all' ? null : renderCommentList(locatedComments.value, activeCommentId.value, jumpToComment, deleteComment),
            ])
          : null,
      ];
    };
  },
});

/**
 * 選択している文字列の近くに出す、コメントを付けるボタンを描画する。
 *
 * @param position ボタンを出す位置
 * @param onClick ボタンを押したときの処理
 */
function renderSelectionButton(
  position: ButtonPosition,
  onClick: () => void,
)
{
  return h(
    'button',
    {
      class: 'review-comments-selection-button',
      type: 'button',
      style: { top: `${position.top}px`, left: `${position.left}px` },
      // クリックで選択が外れないようにする
      onMousedown: (event: MouseEvent) => event.preventDefault(),
      onClick,
    },
    'コメント',
  );
}

/**
 * パネルの見出し（タブ・ダウンロードのボタン・閉じるボタン）を描画する。
 *
 * @param activeTab 選択中のタブ
 * @param pageCount 開いているページのコメントの数
 * @param totalCount サイト全体のコメントの数（ダウンロードの対象）
 * @param onSelectTab タブを選んだときの処理
 * @param onDownload ダウンロードのボタンを押したときの処理
 * @param onClose 閉じるボタンを押したときの処理
 */
function renderPanelHeader(
  activeTab: PanelTab,
  pageCount: number,
  totalCount: number,
  onSelectTab: (tab: PanelTab) => void,
  onDownload: (extension: 'md' | 'json') => void,
  onClose: () => void,
)
{
  return h('header', { class: 'review-comments-header' }, [
    h('div', { class: 'review-comments-title-row' }, [
      h('div', { class: 'review-comments-tabs', role: 'tablist' }, [
        renderTab('page', `このページ（${pageCount}）`, activeTab, onSelectTab),
        renderTab('all', `全ページ（${totalCount}）`, activeTab, onSelectTab),
      ]),
      h('button', { class: 'review-comments-button', type: 'button', onClick: onClose }, '閉じる'),
    ]),
    h('div', { class: 'review-comments-download' }, [
      h('span', `サイト全体の ${totalCount} 件をダウンロード：`),
      h('button', { class: 'review-comments-button', type: 'button', disabled: totalCount === 0, onClick: () => onDownload('md') }, 'Markdown'),
      h('button', { class: 'review-comments-button', type: 'button', disabled: totalCount === 0, onClick: () => onDownload('json') }, 'JSON'),
    ]),
  ]);
}

/**
 * パネルのタブを 1 つ描画する。
 *
 * @param tab このタブ
 * @param label タブに出す名前
 * @param activeTab 選択中のタブ
 * @param onSelect タブを選んだときの処理
 */
function renderTab(
  tab: PanelTab,
  label: string,
  activeTab: PanelTab,
  onSelect: (tab: PanelTab) => void,
)
{
  const isActive = tab === activeTab;
  return h(
    'button',
    {
      class: ['review-comments-tab', { 'review-comments-tab-active': isActive }],
      type: 'button',
      role: 'tab',
      'aria-selected': isActive,
      onClick: () => onSelect(tab),
    },
    label,
  );
}

/**
 * コメントのあるページの一覧。「表示名（パス）」と数を出し、クリックするとそのページへ移る
 *
 * @param counts md の相対パスから、そのページのコメントの数へのマップ（パスの順）
 * @param titles md の相対パスから、ページの表示名へのマップ。表示名のないページ（サイドバーにないページ）は、パスだけを出す
 * @param currentPagePath 開いているページの md の相対パス
 * @param onOpen ページを選んだときの処理
 */
function renderPageList(
  counts: ReadonlyMap<string, number>,
  titles: ReadonlyMap<string, string>,
  currentPagePath: string,
  onOpen: (pagePath: string) => void,
)
{
  if (counts.size === 0) {
    return h('p', { class: 'review-comments-empty' }, 'コメントはまだありません。');
  }
  return h(
    'ul',
    { class: 'review-comments-list' },
    [...counts].map(([pagePath, count]) =>
      h('li', { key: pagePath }, [
        h(
          'button',
          {
            class: ['review-comments-page', { 'review-comments-page-current': pagePath === currentPagePath }],
            type: 'button',
            title: 'このページへ移る',
            onClick: () => onOpen(pagePath),
          },
          [renderPageName(pagePath, titles.get(pagePath) ?? null), h('span', { class: 'review-comments-page-count' }, String(count))],
        ),
      ]),
    ),
  );
}

/**
 * ページの名前を描画する。表示名があれば、表示名と md のパスを並べる。
 *
 * @param pagePath ページの md の相対パス
 * @param title ページの表示名。なければ null
 */
function renderPageName(
  pagePath: string,
  title: string | null,
)
{
  if (title === null) {
    return h('span', { class: 'review-comments-page-name' }, h('span', { class: 'review-comments-page-path' }, pagePath));
  }
  return h('span', { class: 'review-comments-page-name' }, [
    h('span', { class: 'review-comments-page-title' }, title),
    h('span', { class: 'review-comments-page-path' }, `（${pagePath}）`),
  ]);
}

/**
 * 開いているページのコメントの一覧を描画する。
 *
 * @param located 開いているページのコメントと、本文の中のその箇所
 * @param activeCommentId 選択中のコメントの id。なければ null
 * @param onJump コメントの引用を押したときの処理
 * @param onDelete 削除のボタンを押したときの処理
 */
function renderCommentList(
  located: readonly LocatedComment[],
  activeCommentId: string | null,
  onJump: (located: LocatedComment) => void,
  onDelete: (id: string) => void,
)
{
  if (located.length === 0) {
    return h('p', { class: 'review-comments-empty' }, '本文の文字列を選択すると、コメントを付けられます。');
  }
  return h(
    'ul',
    { class: 'review-comments-list' },
    located.map((item) =>
      h(
        'li',
        {
          key: item.comment.id,
          class: ['review-comments-item', { 'review-comments-item-active': item.comment.id === activeCommentId }],
          [COMMENT_ID_ATTRIBUTE]: item.comment.id,
        },
        [
          h(
            'button',
            { class: 'review-comments-quote-button', type: 'button', disabled: item.range === null, title: '本文の該当箇所へ移る', onClick: () => onJump(item) },
            h('blockquote', { class: 'review-comments-quote' }, item.comment.anchor.exact),
          ),
          item.range === null ? h('p', { class: 'review-comments-missing' }, '本文の該当箇所が見つかりません') : null,
          h('p', { class: 'review-comments-body' }, item.comment.body),
          h('div', { class: 'review-comments-meta' }, [
            h('time', { datetime: item.comment.createdAt }, formatLocalDateTime(item.comment.createdAt)),
            h('button', { class: 'review-comments-button', type: 'button', onClick: () => onDelete(item.comment.id) }, '削除'),
          ]),
        ],
      ),
    ),
  );
}

/**
 * 選択している本文の文字列を、コメントの対象（範囲とアンカー）として読む。
 *
 * @returns 本文の中の文字列を選択していなければ null
 */
function readSelectionTarget(): CommentTarget | null {
  const root = document.querySelector(CONTENT_SELECTOR);
  const selection = window.getSelection();
  if (root === null || selection === null || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) {
    return null;
  }
  const content = readContentText(root);
  const offsets = rangeToOffsets(content, range);
  const anchor = offsets === null ? null : createTextAnchor(content.text, offsets);
  const anchorOffsets = anchor === null ? null : findTextAnchor(content.text, anchor);
  const anchorRange = anchorOffsets === null ? null : offsetsToRange(content, anchorOffsets);
  return anchor === null || anchorRange === null ? null : { anchor, range: anchorRange };
}

/**
 * 選択の上に出す。画面の上に近ければ（ヘッダーに隠れないよう）選択の下に出し、左右は画面に収める
 *
 * @param range 選択の範囲
 */
function calculateButtonPosition(
  range: Range,
): ButtonPosition
{
  const rect = range.getBoundingClientRect();
  const headerBottom = document.querySelector('.VPNav')?.getBoundingClientRect().bottom ?? 0;
  const above = rect.top - SELECTION_BUTTON_HEIGHT - SELECTION_BUTTON_MARGIN;
  return {
    top: above < headerBottom ? rect.bottom + SELECTION_BUTTON_MARGIN : above,
    left: Math.max(SELECTION_BUTTON_MARGIN, Math.min(rect.left, window.innerWidth - SELECTION_BUTTON_WIDTH - SELECTION_BUTTON_MARGIN)),
  };
}

/**
 * 閉じた details の中の箇所は表示されないので、開いてから移る。見出しに隠れないよう、画面の真ん中に出す
 *
 * @param range 移る先の箇所
 */
function scrollToRange(
  range: Range,
): void
{
  const element = range.startContainer.parentElement;
  for (let details = element?.closest('details'); details; details = details.parentElement?.closest('details')) {
    details.open = true;
  }
  element?.scrollIntoView({ block: 'center' });
}

/**
 * 画面の上の点が、範囲の中にあるかを返す。
 *
 * @param range 本文の中の範囲
 * @param x 画面の左からの位置
 * @param y 画面の上からの位置
 */
function containsPoint(
  range: Range,
  x: number,
  y: number,
): boolean
{
  return [...range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
}

/**
 * crypto.randomUUID は HTTPS か localhost でしか使えないので、使わない（衝突しなければよい）
 */
function createCommentId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 日時を、利用者のタイムゾーンと日本語の書き方の文字列にする。
 *
 * @param dateTime 日時（ISO 8601）
 */
function formatLocalDateTime(
  dateTime: string,
): string
{
  return new Date(dateTime).toLocaleString('ja-JP');
}

/**
 * 日時を、利用者のタイムゾーンでの日付の文字列にする。
 *
 * @param date 日時
 * @returns 利用者のタイムゾーンでの日付（例：2026-11-10）
 */
function formatLocalDate(
  date: Date,
): string
{
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * 文字列をファイルとしてダウンロードさせる。
 *
 * @param fileName 保存するファイルの名前
 * @param text ファイルの内容
 * @param type ファイルの MIME（Multipurpose Internet Mail Extensions）タイプ
 */
function saveFile(
  fileName: string,
  text: string,
  type: string,
): void
{
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
