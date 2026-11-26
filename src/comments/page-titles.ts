// パネルのページの一覧に出す、ページの表示名を集める。
// 表示名は、サイドバーとヘッダーの項目の名前（front matter の title、なければファイル名・フォルダ名）を使う。
// VitePress の設定（themeConfig）はブラウザでも読めるので、サイト全体のサイドバーから集められる（画面のサイドバーは、開いているセクションの中しか出さない）。
import type { DefaultTheme } from 'vitepress';
import { pagePathFromUrlPath } from './page-path.ts';

/**
 * 名前とリンクを持つ項目（サイドバーとヘッダーの項目に共通する部分）
 */
interface TitledLink {
  text?: string;
  link?: string;
  items?: readonly TitledLink[];
}

/**
 * サイドバーとヘッダーの設定から、ページの表示名を集める。
 *
 * @param sidebar VitePress の themeConfig.sidebar。なければ undefined（VitePress の形のまま）
 * @param nav VitePress の themeConfig.nav。なければ undefined（VitePress の形のまま）
 * @returns md の相対パスから、ページの表示名へのマップ。サイドバーの名前を、ヘッダーの名前より優先する
 */
export function collectPageTitles(
  sidebar: DefaultTheme.Sidebar | undefined,
  nav: readonly DefaultTheme.NavItem[] | undefined,
): Map<string, string>
{
  const titles = new Map<string, string>();
  for (const { items, base } of sidebarGroups(sidebar)) {
    addTitles(titles, items, base);
  }
  addTitles(titles, (nav ?? []).flatMap(navLinks), '');
  return titles;
}

/**
 * サイドバーの設定を、項目の並びと、そのリンクの前に付ける base の組にそろえる（サイドバーが 1 本でも、パスごとに分かれていても同じ形にする）。
 *
 * @param sidebar VitePress の themeConfig.sidebar。なければ undefined（VitePress の形のまま）
 */
function sidebarGroups(
  sidebar: DefaultTheme.Sidebar | undefined,
): {
  items: readonly TitledLink[];
  base: string;
}[]
{
  if (sidebar === undefined) {
    return [];
  }
  if (Array.isArray(sidebar)) {
    return [{ items: sidebar, base: '' }];
  }
  return Object.values(sidebar).map((value) => (Array.isArray(value) ? { items: value, base: '' } : { items: value.items, base: value.base }));
}

/**
 * ヘッダーの項目のうち、名前とリンクを持つもの（ドロップダウンの中も含める）
 *
 * @param item ヘッダーの 1 つの項目
 */
function navLinks(
  item: DefaultTheme.NavItem | DefaultTheme.NavItemChildren,
): TitledLink[]
{
  if ('link' in item) {
    return [{ text: item.text, link: item.link }];
  }
  if ('items' in item) {
    return item.items.flatMap(navLinks);
  }
  // 部品（component）の項目は、名前とリンクを持たない
  return [];
}

/**
 * すでに名前のあるページは変えない（先に集めた方を優先する）
 *
 * @param titles md の相対パスから、ページの表示名へのマップ（ここに足す）
 * @param items 名前とリンクを持つ項目
 * @param base サイドバーの項目のリンクの前に付けるパス（VitePress の SidebarMulti の base）
 */
function addTitles(
  titles: Map<string, string>,
  items: readonly TitledLink[],
  base: string,
): void
{
  for (const { text, link, items: children } of items) {
    // text と link は VitePress の設定の項目で、ないことがある（undefined）
    const pagePath = link === undefined || text === undefined ? null : pagePathFromLink(`${base}${link}`);
    if (pagePath !== null && text !== undefined && !titles.has(pagePath)) {
      titles.set(pagePath, text);
    }
    addTitles(titles, children ?? [], base);
  }
}

/**
 * 設定のリンクを、そのページの md の相対パスにする。
 *
 * @param link 設定のリンク（例：/guide/order、/guide/index.md）
 * @returns md の相対パス。サイトの外へのリンクなら null
 */
function pagePathFromLink(
  link: string,
): string | null
{
  if (!link.startsWith('/')) {
    return null;
  }
  return pagePathFromUrlPath(link.replace(/[?#].*$/u, ''), '/');
}
