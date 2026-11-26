// 左のサイドバーの項目の横に、コメントの数を出す。
//
// サイドバーは VitePress の標準テーマの部品なので、描画されたリンクの URL からページを割り出し、
// 項目の文字の要素に属性を付ける（数は review-comments.css が ::after で出す）。
// フォルダ（子の項目を持つ項目）には、フォルダの中のすべてのページの合計を出す。閉じたフォルダの中にあるコメントにも気付けるようにするため。
// ただし、1 階層目のフォルダ（サイドバーの見出しになるセクション）には出さない。中のページがすぐ下に並ぶので合計は要らず、
// ページの数と同じ形で並ぶと、そのページにコメントがあるように見えて紛らわしいため。サイト全体の数はヘッダーに出す。
//
// Notes: 標準テーマのサイドバーの DOM（.VPSidebarItem、.level-0、.item、.text、.items、a.link）に依存する。VitePress を更新したら確かめる。
import { pagePathFromUrlPath } from '../../../src/comments/page-path.ts';

const SIDEBAR_ITEM_SELECTOR = '.VPSidebar .VPSidebarItem';
const ITEM_TEXT_SELECTOR = ':scope > .item .text';
const CHILD_ITEMS_SELECTOR = ':scope > .items';
const LINK_SELECTOR = 'a.link';
/**
 * 1 階層目の項目に付くクラス
 */
const TOP_LEVEL_CLASS = 'level-0';
const COUNT_ATTRIBUTE = 'data-review-comment-count';
const GROUP_ATTRIBUTE = 'data-review-comment-group';

/**
 * サイドバーの各項目に、そのページ（グループなら中のページの合計）のコメントの数を出す。
 *
 * @param counts md の相対パスから、そのページのコメントの数へのマップ
 * @param base VitePress の base
 */
export function applySidebarCommentCounts(
  counts: ReadonlyMap<string, number>,
  base: string,
): void
{
  for (const item of document.querySelectorAll(SIDEBAR_ITEM_SELECTOR)) {
    const text = item.querySelector(ITEM_TEXT_SELECTOR);
    if (text === null) {
      continue;
    }
    const isGroup = item.querySelector(CHILD_ITEMS_SELECTOR) !== null;
    const total =
      isGroup && item.classList.contains(TOP_LEVEL_CLASS)
        ? 0
        : [...item.querySelectorAll(LINK_SELECTOR)].reduce((sum, link) => sum + countOfLink(link, counts, base), 0);
    setAttribute(text, COUNT_ATTRIBUTE, total === 0 ? null : String(total));
    setAttribute(text, GROUP_ATTRIBUTE, isGroup && total !== 0 ? '' : null);
  }
}

/**
 * ページを移ってサイドバーが作り直されたときなどに、数を付け直すため、ページの DOM の変化を知らせる。
 * 変化が続いても、知らせるのは描画のフレームごとに 1 回にする。
 *
 * @param onChange DOM が変化したときに呼ぶ関数
 * @returns 監視をやめる関数
 */
export function observeSidebar(
  onChange: () => void,
): () => void
{
  let frame: number | null = null;
  // 属性の変化は監視しないので、数を付けても、ふたたび知らせることはない
  const observer = new MutationObserver(() => {
    frame ??= requestAnimationFrame(() => {
      frame = null;
      onChange();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    if (frame !== null) {
      cancelAnimationFrame(frame);
    }
  };
}

/**
 * サイドバーのリンクが指すページの、コメントの数を返す。サイトの外へのリンクなら 0。
 *
 * @param link サイドバーのリンクの要素
 * @param counts md の相対パスから、そのページのコメントの数へのマップ
 * @param base サイトの base（VitePress の site.base）
 */
function countOfLink(
  link: Element,
  counts: ReadonlyMap<string, number>,
  base: string,
): number
{
  if (!(link instanceof HTMLAnchorElement)) {
    return 0;
  }
  const url = new URL(link.href);
  if (url.origin !== location.origin) {
    return 0;
  }
  const pagePath = pagePathFromUrlPath(url.pathname, base);
  return pagePath === null ? 0 : (counts.get(pagePath) ?? 0);
}

/**
 * 要素の属性を、値に合わせて付けるか消す。
 *
 * @param element 属性を付ける要素
 * @param name 属性の名前
 * @param value null なら属性を消す。値が同じなら何もしない
 */
function setAttribute(
  element: Element,
  name: string,
  value: string | null,
): void
{
  if (value === null) {
    element.removeAttribute(name);
  } else if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}
