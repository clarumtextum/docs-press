// コメントに覚えるページのパス（公開するフォルダからの md の相対パス）と、ページの URL のパスを変換する。

const INDEX_PAGE = 'index.md';

/**
 * URL のパスを、そのページの md の相対パスにする。
 *
 * @param pathname URL のパス（例：/docs/guide/order.html）。VitePress の設定のリンクのように、.md で終わるパスも受け付ける
 * @param base VitePress の base（例：/docs/）
 * @returns md の相対パス（例：guide/order.md）。base の外のパスや、壊れたパスなら null
 */
export function pagePathFromUrlPath(
  pathname: string,
  base: string,
): string | null
{
  if (!pathname.startsWith(base)) {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(pathname.slice(base.length));
  } catch {
    return null;
  }
  if (path === '' || path.endsWith('/')) {
    return `${path}${INDEX_PAGE}`;
  }
  return `${path.replace(/\.(?:html|md)$/u, '')}.md`;
}

/**
 * md の相対パスを、そのページの URL のパスにする。
 *
 * @param pagePath md の相対パス（例：guide/order.md）
 * @param cleanUrls VitePress の cleanUrls（URL に .html を付けないか）
 * @returns base を除いた URL のパス（例：/guide/order.html）
 */
export function pageUrlPath(
  pagePath: string,
  cleanUrls: boolean,
): string
{
  let path: string;
  if (pagePath === INDEX_PAGE || pagePath.endsWith(`/${INDEX_PAGE}`)) {
    path = pagePath.slice(0, -INDEX_PAGE.length);
  } else {
    path = pagePath.replace(/\.md$/u, cleanUrls ? '' : '.html');
  }
  return encodeURI(`/${path}`);
}
