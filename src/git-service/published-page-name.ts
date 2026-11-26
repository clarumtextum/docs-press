// 公開したページを、PR（Pull Request）の画面の一覧（ビルドやチェック）で見分けるための名前。Bitbucket と GitHub で共通にする。

/**
 * URL のパス（例：docs/press/preview/pr-12）を入れ、どこに公開したかを一覧で見分けられるようにする
 *
 * @param url 公開したページ（index.html）の URL
 * @returns 例：「ドキュメント（docs/press/preview/pr-12）」。バケットのルートなら「ドキュメント（/）」
 */
export function publishedPageName(
  url: string,
): string
{
  const path = new URL(url).pathname.replace(/^\/+/, '').replace(/\/?index\.html$/, '');
  return `ドキュメント（${path || '/'}）`;
}
