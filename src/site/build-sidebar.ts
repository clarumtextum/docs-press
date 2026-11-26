// サイドバーを作る。並びの規則は README の「front matter」を参照。
// 多くは vitepress-sidebar のオプションで済ませ、足りない部分（並び順の規則、index.md に title がないときのセクション名）を補う。
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { DefaultTheme } from 'vitepress';
import { generateSidebar } from 'vitepress-sidebar';
import type { SidebarSortItem } from 'vitepress-sidebar/types';
import { orderValue, readFrontMatterValues } from '../front-matter/front-matter-values.ts';

const INDEX_FILE = 'index.md';
const MARKDOWN_SUFFIX = '.md';

/**
 * 公開するフォルダ（作業フォルダのコピー）からサイドバーを作る。
 *
 * - ページのタイトルは front matter の title、なければファイル名（.md を除く）。見出し（H1）は使わない。
 * - フォルダはセクションになり、index.md があればセクション名をクリックすると開く。index.md はページの一覧に含めない。
 * - セクション名は index.md の title、なければフォルダ名。
 * - order を指定したものが先（数値の昇順）、指定のないものはその後に名前順。ページとセクションは混ぜて並べる。
 *
 * @param documentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 */
export function buildSidebar(
  documentsDirectory: string,
): DefaultTheme.SidebarItem[]
{
  const sidebar = generateSidebar({
    // vitepress-sidebar は documentRootPath をカレントディレクトリからの相対パスとして読む
    documentRootPath: relative(process.cwd(), documentsDirectory),
    useTitleFromFrontmatter: true,
    useFolderTitleFromIndexFile: true,
    useFolderLinkFromIndexFile: true,
    sortMenusByCustomFunction: compareSidebarItems,
    // セクションを折りたためるようにし、最初は開いておく
    collapsed: false,
  });
  // 配列で返さないのは、options を配列で渡した（複数のサイドバーを作る）場合だけ
  if (!Array.isArray(sidebar)) {
    throw new Error('vitepress-sidebar が、サイドバーの項目の配列を返しませんでした');
  }
  return sidebar.map((item) => withFolderTitle(item, documentsDirectory));
}

/**
 * vitepress-sidebar の sortMenusByFrontmatterOrder は、order が文字列の "3" でも数値として扱い、
 * order がないものの位置を 1 つの数値（frontmatterOrderDefaultValue）でしか指定できないので、並び替えは自作する
 *
 * @param a 比べる項目
 * @param b 比べるもう一方の項目
 */
function compareSidebarItems(
  a: SidebarSortItem,
  b: SidebarSortItem,
): number
{
  const keyA = sortKey(a);
  const keyB = sortKey(b);
  if (keyA.group !== keyB.group) {
    return keyA.group - keyB.group;
  }
  if (keyA.order !== keyB.order) {
    return keyA.order - keyB.order;
  }
  return keyA.name < keyB.name ? -1 : keyA.name > keyB.name ? 1 : 0;
}

/**
 * order を指定したもの（group 0）が先、指定のないもの（group 1）が後。名前はページなら .md を除いたファイル名、セクションならフォルダ名
 *
 * @param item サイドバーの項目
 */
function sortKey(
  item: SidebarSortItem,
): {
  group: number;
  order: number;
  name: string;
}
{
  const order = orderValue(item.frontmatter['order']);
  const name = item.isDirectory ? item.fileName : item.fileName.slice(0, -MARKDOWN_SUFFIX.length);
  return order === null ? { group: 1, order: 0, name } : { group: 0, order, name };
}

/**
 * vitepress-sidebar の useFolderTitleFromIndexFile は、index.md に title がないとセクション名を「index」にするので、フォルダ名に戻す
 *
 * @param item サイドバーの項目
 * @param documentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 */
function withFolderTitle(
  item: DefaultTheme.SidebarItem,
  documentsDirectory: string,
): DefaultTheme.SidebarItem
{
  if (item.items === undefined) {
    return item;
  }
  const items = item.items.map((child) => withFolderTitle(child, documentsDirectory));
  const indexPath = item.link?.endsWith(`/${INDEX_FILE}`) ? join(documentsDirectory, item.link) : null;
  if (indexPath === null || !existsSync(indexPath) || readFrontMatterValues(indexPath).title !== null) {
    return { ...item, items };
  }
  const folderName = item.link?.split('/').at(-2) ?? item.text;
  return { ...item, text: folderName, items };
}
