// 検索の結果から移ったページで、検索語の出現箇所をハイライトし、キーで次の箇所へ移れるようにするコンポーネント。
//
// - 標準のローカル検索（VPLocalSearchBox）で結果を選んだとき（クリックか Enter）の検索語を覚えておき、移ったあとの本文に印を付ける。
// - 印は CSS Custom Highlight API で付ける。本文の DOM を書き換えないので、Vue の描画や図のコンポーネントとぶつからない。
//   この API がないブラウザでは何もしない（検索そのものは使える）。
// - 画面の右上にバー（検索語、何番目の箇所か、前へ・次へ・閉じる）を出す。
//   Enter・F3 で次の箇所へ、Shift+Enter・Shift+F3 で前の箇所へ、Esc で閉じる。
// - 検索を使わずにほかのページへ移ったら消す。
import { defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { type Router, useRouter } from 'vitepress';
import { tokenizeJapanese } from '../../../src/search/local-search-options.ts';

const SEARCH_BOX_SELECTOR = '.VPLocalSearchBox';
/**
 * 検索の結果のうち、矢印キーやマウスで選ばれているもの（Enter で移る先）
 */
const SELECTED_SEARCH_RESULT_SELECTOR = '.VPLocalSearchBox a.result.selected';
const SEARCH_RESULT_SELECTOR = '.VPLocalSearchBox a.result';
const SEARCH_INPUT_SELECTOR = '.VPLocalSearchBox input';
/**
 * ヘッダーの検索ボタン。検索の画面を閉じると、ここにフォーカスが戻る
 */
const SEARCH_BUTTON_SELECTOR = '.VPNavBarSearch';
const CONTENT_SELECTOR = '.vp-doc';
/**
 * 画面の上に貼り付く帯（ヘッダーと、幅 960px 未満でその下に出る「Menu」の帯）
 */
const HEADER_SELECTORS = [
  '.VPNav',
  '.VPLocalNav',
];
const FOOTER_SELECTOR = '.VPDocFooter';
/**
 * 図（SVG）の中の文字と、見出しの横の「#」は対象にしない
 */
const EXCLUDED_TEXT_SELECTORS = [
  'svg',
  'script',
  'style',
  '.header-anchor',
];
/**
 * 文字を入力する要素。ここでの Enter と Esc は横取りしない
 */
const EDITABLE_SELECTORS = [
  'input',
  'textarea',
  'select',
];
/**
 * Enter で操作できる要素。ここにフォーカスがあるときの Enter は横取りしない
 */
const INTERACTIVE_SELECTORS = [
  'a[href]',
  'button',
  'summary',
  "[role='button']",
  "[role='link']",
];
const HIGHLIGHT_NAME = 'search-keyword';
const CURRENT_HIGHLIGHT_NAME = 'search-keyword-current';

export const SearchKeywordBar = defineComponent({
  name: 'SearchKeywordBar',
  /**
   * 検索語のバーの状態とイベントの処理を用意し、バーを描画する関数を返す。
   */
  setup() {
    const router = useRouter();
    // 表示している検索語（null のときはバーを出さない）
    const keyword = ref<string | null>(null);
    const ranges = shallowRef<Range[]>([]);
    const currentIndex = ref(0);
    // 検索の結果を選んでから、そのページに移り終わるまでの検索語
    let pendingKeyword: string | null = null;
    let previousAfterRouteChange: Router['onAfterRouteChange'];

    /**
     * 検索の入力欄の検索語を、ページを移り終わったときに使うために覚えておく。
     */
    function rememberKeyword(): void {
      const input = document.querySelector(SEARCH_INPUT_SELECTOR);
      pendingKeyword = input instanceof HTMLInputElement ? input.value.trim() : null;
    }

    /**
     * 覚えておいた検索語を、本文の描画を待ってから表示する。検索語がなければバーを消す。
     */
    async function applyPendingKeyword(): Promise<void> {
      const text = pendingKeyword;
      pendingKeyword = null;
      if (text === null || text === '') {
        clear();
        return;
      }
      // 本文の描画と、VitePress の見出しまでのスクロール（nextTick で行う）を待つ
      await nextTick();
      await new Promise((resolve) => requestAnimationFrame(resolve));
      show(text);
    }

    /**
     * 本文の中の検索語の箇所を探してハイライトし、バーを出す。
     *
     * @param text 検索語
     */
    function show(
      text: string,
    ): void
    {
      const content = document.querySelector(CONTENT_SELECTOR);
      const found = content === null ? [] : findKeywordRanges(content, text);
      keyword.value = text;
      ranges.value = found;
      // 移った先の見出しより後にある、最初の箇所から始める
      currentIndex.value = Math.max(0, found.findIndex(isAfterHashTarget));
      paint();
      blurSearchButton();
      const current = found[currentIndex.value] ?? null;
      if (current !== null && !isRangeVisible(current)) {
        scrollToRange(current);
      }
    }

    /**
     * 選択中の箇所を前か次に移し、そこまでスクロールする。
     *
     * @param step 進む数（前の箇所なら -1）。端を越えたら反対の端に戻る
     */
    function move(
      step: number,
    ): void
    {
      const count = ranges.value.length;
      if (count === 0) {
        return;
      }
      currentIndex.value = (currentIndex.value + step + count) % count;
      paint();
      scrollToRange(ranges.value[currentIndex.value]!);
    }

    /**
     * バーとハイライトを消す。
     */
    function clear(): void {
      keyword.value = null;
      ranges.value = [];
      CSS.highlights.delete(HIGHLIGHT_NAME);
      CSS.highlights.delete(CURRENT_HIGHLIGHT_NAME);
    }

    /**
     * 検索語の箇所と、選択中の箇所をハイライトする。
     */
    function paint(): void {
      const current = ranges.value[currentIndex.value] ?? null;
      CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges.value));
      const currentHighlight = new Highlight(...(current === null ? [] : [current]));
      currentHighlight.priority = 1;
      CSS.highlights.set(CURRENT_HIGHLIGHT_NAME, currentHighlight);
    }

    /**
     * 検索の結果をクリックしたとき、検索語を覚えておく。同じページの中なら、すぐに表示する。
     *
     * @param event 検索の結果のクリック
     */
    function onClick(
      event: MouseEvent,
    ): void
    {
      const link = event.target instanceof Element ? event.target.closest(SEARCH_RESULT_SELECTOR) : null;
      // 修飾キー付きのクリックは別のタブで開くので、このページでは何もしない
      if (!(link instanceof HTMLAnchorElement) || event.button !== 0 || hasModifierKey(event)) {
        return;
      }
      rememberKeyword();
      // 同じページの中で移るときは、VitePress は onAfterRouteChange を呼ばない（このときは、もうスクロールし終わっている）
      if (new URL(link.href).pathname === location.pathname) {
        void applyPendingKeyword();
      }
    }

    /**
     * キー入力で、検索語の箇所を移る（F3・Enter）かバーを閉じる（Escape）。検索の画面で Enter を押したときは、検索語を覚えておく。
     *
     * @param event ページのキー入力
     */
    function onKeydown(
      event: KeyboardEvent,
    ): void
    {
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(SEARCH_BOX_SELECTOR)) {
        if (event.key === 'Enter' && document.querySelector(SELECTED_SEARCH_RESULT_SELECTOR) !== null) {
          rememberKeyword();
        }
        return;
      }
      if (keyword.value === null || isEditable(target)) {
        return;
      }
      // Enter は、リンクやボタンにフォーカスがあるときは、その操作に任せる
      const isNextKey = event.key === 'F3' || (event.key === 'Enter' && !isInteractive(target));
      if (isNextKey) {
        event.preventDefault();
        move(event.shiftKey ? -1 : 1);
      } else if (event.key === 'Escape') {
        clear();
      }
    }

    onMounted(() => {
      if (!('highlights' in CSS)) {
        return;
      }
      previousAfterRouteChange = router.onAfterRouteChange;
      router.onAfterRouteChange = async (href) => {
        await previousAfterRouteChange?.(href);
        await applyPendingKeyword();
      };
      // 検索の画面の処理より先に、選ばれた結果と検索語を読むため、capture で受ける
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKeydown, true);
    });

    onBeforeUnmount(() => {
      if (!('highlights' in CSS)) {
        return;
      }
      router.onAfterRouteChange = previousAfterRouteChange;
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeydown, true);
      clear();
    });

    return () =>
      renderBar(keyword.value, ranges.value.length, currentIndex.value, {
        onPrevious: () => move(-1),
        onNext: () => move(1),
        onClose: clear,
      });
  },
});

interface BarHandlers {
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}

/**
 * 検索語・箇所の数・前後と閉じるボタンを並べたバーを描画する。
 *
 * @param keyword 検索語。なければバーを出さない
 * @param count 検索語の出現箇所の数
 * @param currentIndex 選択中の箇所の位置（0 から）
 * @param handlers バーのボタンを押したときの処理
 */
function renderBar(
  keyword: string | null,
  count: number,
  currentIndex: number,
  handlers: BarHandlers,
)
{
  if (keyword === null) {
    return null;
  }
  return h('div', { class: 'search-keyword-bar', role: 'status' }, [
    h('span', { class: 'search-keyword-bar-keyword', title: keyword }, keyword),
    h('span', { class: 'search-keyword-bar-count' }, count === 0 ? '見つかりません' : `${currentIndex + 1} / ${count}`),
    renderButton('vpi-chevron-up', '前の箇所（Shift+Enter）', handlers.onPrevious, count === 0),
    renderButton('vpi-chevron-down', '次の箇所（Enter）', handlers.onNext, count === 0),
    renderButton('search-keyword-bar-close-icon', 'ハイライトを消す（Esc）', handlers.onClose, false),
  ]);
}

/**
 * バーのアイコンのボタンを 1 つ描画する。
 *
 * @param iconClass アイコンのクラス
 * @param label ボタンの説明（title と aria-label）
 * @param onClick ボタンを押したときの処理
 * @param disabled 押せなくするときは true
 */
function renderButton(
  iconClass: string,
  label: string,
  onClick: () => void,
  disabled: boolean,
)
{
  return h('button', { class: 'search-keyword-bar-button', type: 'button', title: label, 'aria-label': label, disabled, onClick }, [
    h('span', { class: iconClass, 'aria-hidden': 'true' }),
  ]);
}

/**
 * 本文の中の、検索語の出現箇所を文書の順に返す。
 *
 * 検索語は、索引と同じく tokenizeJapanese で語に分け、どの語の箇所も返す（大文字と小文字は区別しない）。
 * 表示されていない箇所（閉じた details の中など）は除く。
 *
 * Notes: 1 つのテキストノードの中の箇所だけを探す。強調などのタグをまたぐ箇所は見つからない。
 * また、検索のあいまい一致（VitePress の既定の fuzzy）でだけ当たった語は、本文にそのままの形で出ないので印が付かない。
 *
 * @param root 本文の要素
 * @param text 検索語
 */
function findKeywordRanges(
  root: Element,
  text: string,
): Range[]
{
  const pattern = createKeywordPattern(text);
  if (pattern === null) {
    return [];
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(EXCLUDED_TEXT_SELECTORS.join(', ')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const ranges: Range[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    // SHOW_TEXT で絞っているので、テキストノード以外は来ない（型を絞るために確かめる）
    if (!(node instanceof Text)) {
      continue;
    }
    for (const match of node.data.matchAll(pattern)) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      ranges.push(range);
    }
  }
  return ranges.filter((range) => range.getClientRects().length > 0);
}

/**
 * 長い語を先に試し、短い語がその一部だけに当たらないようにする
 *
 * @param text 検索語
 * @returns 検索語が記号と空白だけ（語がない）なら null
 */
function createKeywordPattern(
  text: string,
): RegExp | null
{
  const terms = [...new Set(tokenizeJapanese(text))].sort((left, right) => right.length - left.length);
  if (terms.length === 0) {
    return null;
  }
  return new RegExp(terms.map(escapeRegExp).join('|'), 'giu');
}

/**
 * 文字列の中の正規表現の記号を、文字としてそのまま合うようにエスケープする。
 *
 * @param text 正規表現の中にそのまま書く文字列
 */
function escapeRegExp(
  text: string,
): string
{
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * URL の # が指す見出しと同じか、それより後にある箇所か（# がないときは、すべての箇所）
 *
 * @param range 検索語の出現箇所
 */
function isAfterHashTarget(
  range: Range,
): boolean
{
  const target = location.hash === '' ? null : document.getElementById(decodeURIComponent(location.hash.slice(1)));
  return target === null || (target.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/**
 * 画面の上に貼り付く帯と、画面の下に貼り付けたページの下（前と次のページへのリンク）の間に見えているか
 *
 * @param range 検索語の出現箇所
 */
function isRangeVisible(
  range: Range,
): boolean
{
  const rect = range.getBoundingClientRect();
  const { top, bottom } = visibleArea();
  return rect.top >= top && rect.bottom <= bottom;
}

/**
 * 見えている範囲の真ん中に来るようにスクロールする
 *
 * @param range 移る先の箇所
 */
function scrollToRange(
  range: Range,
): void
{
  const rect = range.getBoundingClientRect();
  const { top, bottom } = visibleArea();
  window.scrollTo({ top: window.scrollY + rect.top + rect.height / 2 - (top + bottom) / 2 });
}

/**
 * 画面のうち、ヘッダーとフッターに隠れずに本文が見える範囲（上端と下端）を返す。
 */
function visibleArea(): {
  top: number;
  bottom: number;
} {
  const top = Math.max(0, ...[...document.querySelectorAll(HEADER_SELECTORS.join(', '))].map((header) => header.getBoundingClientRect().bottom));
  const footerTop = document.querySelector(FOOTER_SELECTOR)?.getBoundingClientRect().top ?? window.innerHeight;
  return { top, bottom: Math.min(window.innerHeight, footerTop) };
}

/**
 * 検索の画面を閉じたあと、フォーカスがヘッダーの検索ボタンに戻ると、Enter で検索の画面が開いてしまうので外す
 */
function blurSearchButton(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest(SEARCH_BUTTON_SELECTOR) !== null) {
    active.blur();
  }
}

/**
 * クリックで修飾キー（Ctrl・Shift・Alt・Meta）を押しているかを返す。
 *
 * @param event クリック
 */
function hasModifierKey(
  event: MouseEvent,
): boolean
{
  return event.ctrlKey || event.shiftKey || event.altKey || event.metaKey;
}

/**
 * 要素が文字を入力できる要素かを返す。
 *
 * @param element キー入力を受けた要素。なければ null
 */
function isEditable(
  element: Element | null,
): boolean
{
  return element instanceof HTMLElement && (element.isContentEditable || element.matches(EDITABLE_SELECTORS.join(', ')));
}

/**
 * VitePress はページを移るたびに、ページの先頭の要素（スキップリンクのための span）にフォーカスを移す。
 * そこにフォーカスがあるときも Enter を受けるよう、フォーカスがないことではなく、操作できる要素でないことを見る
 *
 * @param element キー入力を受けた要素。なければ null
 */
function isInteractive(
  element: Element | null,
): boolean
{
  return element?.closest(INTERACTIVE_SELECTORS.join(', ')) != null;
}
