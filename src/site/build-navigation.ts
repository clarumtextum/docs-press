// ヘッダーの項目（themeConfig.nav）と、ヘッダーの項目ごとのサイドバー（themeConfig.sidebar）を作る。
// 並びの規則を 2 か所に持たないよう、build-sidebar.ts が作る 1 本のサイドバーの木を分けて使う。
// ヘッダーの項目は、指定（_settings.yaml の navigation）がなければ 1 階層目の項目、あれば指定した項目。
// サイドバーには、開いているページが属する項目の中だけを、リンクではない見出しの下に出す。
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DefaultTheme } from 'vitepress';
import { buildSidebar } from './build-sidebar.ts';
import { type NavigationItemSetting, navigationItemError } from './read-site-settings.ts';
import { readSiteTitle } from './read-site-title.ts';

const INDEX_FILE = 'index.md';
const MARKDOWN_SUFFIX = '.md';

/**
 * ヘッダーの項目と、ページのパスをキーにしたサイドバー
 */
export interface SiteNavigation {
  nav: DefaultTheme.NavItemWithLink[];
  sidebar: DefaultTheme.SidebarMulti;
}

/**
 * ヘッダーの 1 つの項目が受け持つ範囲（フォルダか、1 つのページ）
 */
interface NavigationArea {
  /**
   * 公開するフォルダからの相対パス（api/order、overview.md）
   */
  path: string;
  isFolder: boolean;
  /**
   * ヘッダーとサイドバーの見出しに出す名前
   */
  text: string;
  /**
   * build-sidebar.ts の木の中の、この範囲のノード
   */
  item: DefaultTheme.SidebarItem;
}

/**
 * 公開するフォルダ（作業フォルダのコピー）から、ヘッダーの項目とサイドバーを作る。
 *
 * - 指定がなければ、ヘッダーには 1 階層目の項目（ページとセクション）を、サイドバーの 1 階層目と同じ順で出す。
 * - 指定があれば、ヘッダーには指定した項目だけを、指定した順で出す。名前は指定の text、なければサイドバーと同じ名前。
 * - ヘッダーの項目のリンク先は、ページならそのページ、セクションなら index.md、index.md がなければサイドバーの並びで最初のページ。
 * - サイドバーは、ページのパス（VitePress の page.relativePath の先頭に / を付けたもの）の前方一致で選ばれ、長いキーが優先される。
 *   セクションは `/api/`、ページは `/overview.md`、トップページは `/index.md` をキーにする。
 *   指定した項目のどれにも含まれないページには、そのページの 1 階層目のサイドバー（指定がないときと同じもの）を出す。
 * - サイドバーの先頭は項目の名前の見出し（リンクではない）。ページとトップページは見出しだけを出す。
 * - 範囲が重なる項目（api と api/order）では、開いているページを含む、パスのいちばん長い項目だけを選択中にする。
 *
 * @param documentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 * @param navigationSettings ヘッダーの項目の指定。空なら、1 階層目の項目を出す
 * @throws DocsPressError 指定したパスが見つからない、md 以外のファイル、ページのないフォルダの場合
 */
export function buildNavigation(
  documentsDirectory: string,
  navigationSettings: NavigationItemSetting[],
): SiteNavigation
{
  const sidebarTree = buildSidebar(documentsDirectory);
  const topLevelAreas = sidebarTree.flatMap((item) => {
    const area = areaOf(item, 1);
    return area === null ? [] : [area];
  });
  const navigationAreas =
    navigationSettings.length === 0 ? topLevelAreas : specifiedAreas(documentsDirectory, sidebarTree, navigationSettings);

  const sidebar: DefaultTheme.SidebarMulti = {};
  if (existsSync(join(documentsDirectory, INDEX_FILE))) {
    sidebar[`/${INDEX_FILE}`] = [headingItem(readSiteTitle(documentsDirectory))];
  }
  // 指定した項目と同じキーになる 1 階層目のサイドバーは、後から指定した項目のもので上書きする
  for (const area of [...topLevelAreas, ...navigationAreas]) {
    sidebar[sidebarKey(area)] = [headingItem(area.text, area.item.items)];
  }
  const nav = navigationAreas.flatMap((area) => {
    const link = area.isFolder ? (area.item.link ?? firstLinkIn(area.item.items ?? [])) : (area.item.link ?? null);
    return link === null ? [] : [{ text: area.text, link, activeMatch: activeMatch(area, navigationAreas) }];
  });
  return { nav, sidebar };
}

/**
 * 指定した項目の範囲。パスはサイドバーの木の中から探す
 *
 * @param documentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 * @param sidebarTree build-sidebar.ts が作るサイドバーの木
 * @param navigationSettings ヘッダーの項目の指定
 */
function specifiedAreas(
  documentsDirectory: string,
  sidebarTree: DefaultTheme.SidebarItem[],
  navigationSettings: NavigationItemSetting[],
): NavigationArea[]
{
  const areas = new Map(allAreas(sidebarTree, 1).map((area) => [area.path, area]));
  return navigationSettings.map((setting, index) => {
    const area = areas.get(setting.path) ?? null;
    if (area === null) {
      throw navigationItemError(index, setting.path, notFoundReason(join(documentsDirectory, setting.path)));
    }
    return { ...area, text: setting.text ?? area.text };
  });
}

/**
 * サイドバーの木の中の、すべてのページとセクションの範囲（入れ子のセクションの中も含む）
 *
 * @param items サイドバーの木のノード
 * @param depth items の階層（1 階層目が 1）
 */
function allAreas(
  items: DefaultTheme.SidebarItem[],
  depth: number,
): NavigationArea[]
{
  return items.flatMap((item) => {
    const area = areaOf(item, depth);
    const children = item.items === undefined ? [] : allAreas(item.items, depth + 1);
    return area === null ? children : [area, ...children];
  });
}

/**
 * サイドバーの木の 1 つのノードの範囲。
 * vitepress-sidebar はセクションのパスを出さないので、セクションの中のリンク（/api/order/create など）の先頭の depth 個の部分から読む
 *
 * @param item サイドバーの木の 1 つのノード
 * @param depth ノードの階層（1 階層目が 1）
 * @returns リンクを 1 つも含まないノードなら null
 */
function areaOf(
  item: DefaultTheme.SidebarItem,
  depth: number,
): NavigationArea | null
{
  const text = item.text ?? '';
  if (item.items === undefined) {
    if (item.link === undefined) {
      return null;
    }
    return { path: `${withoutMarkdownSuffix(item.link).slice(1)}${MARKDOWN_SUFFIX}`, isFolder: false, text, item };
  }
  const firstLink = item.link ?? firstLinkIn(item.items);
  if (firstLink === null) {
    return null;
  }
  return { path: firstLink.split('/').slice(1, depth + 1).join('/'), isFolder: true, text, item };
}

/**
 * 指定したパスがサイドバーの木にないときの理由
 *
 * @param path 指定したパスの絶対パス
 */
function notFoundReason(
  path: string,
): string
{
  if (!existsSync(path)) {
    return 'が見つかりません';
  }
  if (statSync(path).isDirectory()) {
    return 'は、中に公開するページのないフォルダです';
  }
  return 'は、フォルダか md のページを指定してください';
}

/**
 * 範囲のサイドバーのキーを返す。フォルダなら「/api/」、ページなら「/overview.md」の形。
 *
 * @param area ヘッダーの 1 つの項目の範囲
 */
function sidebarKey(
  area: NavigationArea,
): string
{
  return area.isFolder ? `/${area.path}/` : `/${area.path}`;
}

/**
 * 選択中にするパスの正規表現。VitePress は、page.relativePath の先頭に / を付け、末尾の .md（index.md なら index.md）を除いたものと比べる。
 * フォルダの中にほかの項目があれば、そのパスは否定先読みで外す（api の中の api/order を開いているときは、api/order だけを選択中にする）
 *
 * @param area ヘッダーの 1 つの項目の範囲
 * @param navigationAreas ヘッダーのすべての項目の範囲
 */
function activeMatch(
  area: NavigationArea,
  navigationAreas: NavigationArea[],
): string
{
  if (!area.isFolder) {
    return `^${escapeRegularExpression(`/${withoutMarkdownSuffix(area.path)}`)}$`;
  }
  const innerPatterns = navigationAreas
    .filter((other) => other.path.startsWith(`${area.path}/`))
    .map((other) => {
      const innerPath = other.path.slice(area.path.length + 1);
      return other.isFolder ? `${escapeRegularExpression(innerPath)}/` : `${escapeRegularExpression(withoutMarkdownSuffix(innerPath))}$`;
    });
  const exclusion = innerPatterns.length === 0 ? '' : `(?!${innerPatterns.join('|')})`;
  return `^${escapeRegularExpression(`/${area.path}/`)}${exclusion}`;
}

/**
 * サイドバーの先頭に出す、リンクではない見出し。items が空でも見出しとして出すよう、items は必ず付ける。
 * collapsed を付けないので折りたためない
 *
 * @param text 見出しの名前
 * @param items 見出しの下に出す項目
 */
function headingItem(
  text: string,
  items: DefaultTheme.SidebarItem[] = [],
): DefaultTheme.SidebarItem
{
  return { text, items };
}

/**
 * サイドバーの並びで最初に見つかるリンク（入れ子のセクションの中も含めて、上から順に探す）
 *
 * @param items 探すサイドバーの項目
 */
function firstLinkIn(
  items: DefaultTheme.SidebarItem[],
): string | null
{
  for (const item of items) {
    const link = item.link ?? (item.items === undefined ? null : firstLinkIn(item.items));
    if (link !== null) {
      return link;
    }
  }
  return null;
}

/**
 * 末尾の .md を除く。
 *
 * @param link リンクかパス
 */
function withoutMarkdownSuffix(
  link: string,
): string
{
  return link.endsWith(MARKDOWN_SUFFIX) ? link.slice(0, -MARKDOWN_SUFFIX.length) : link;
}

/**
 * 正規表現の特別な文字の前に「\」を付ける。
 *
 * @param text 正規表現の中にそのまま書く文字列
 */
function escapeRegularExpression(
  text: string,
): string
{
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
