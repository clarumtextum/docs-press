// コマンドの引数の --publish_base_path（サイトを配信する URL のパス）を読む。
import { DocsPressError } from '../errors/docs-press-error.ts';

/**
 * パスの 1 階層の名前に使える文字（URL でそのまま書ける文字）
 */
const PATH_SEGMENT_PATTERN = /^[A-Za-z0-9._~-]+$/;

/**
 * 「bucket/aaa」と「/bucket/aaa/」のどちらで書かれても、VitePress の base の形（先頭と末尾に「/」）にそろえる。
 * 「./」のような相対パスは止める。VitePress の base は絶対パスが前提で、深い階層のページや画像、検索の表示が壊れるため。
 *
 * @param value コマンドの引数の値。指定がなければ null
 * @returns 指定がなければ null
 * @throws DocsPressError URL のパスとして使えない値の場合
 */
export function parsePublishBasePathArgument(
  value: string | null,
): string | null
{
  if (value === null) {
    return null;
  }
  const path = value.replace(/^\/+|\/+$/g, '');
  if (path === '') {
    if (value === '') {
      throw invalidPublishBasePathError(value);
    }
    return '/';
  }
  const segments = path.split('/');
  if (!segments.every((segment) => PATH_SEGMENT_PATTERN.test(segment) && segment !== '.' && segment !== '..')) {
    throw invalidPublishBasePathError(value);
  }
  return `/${path}/`;
}

/**
 * --publish_base_path の値が誤っていることを表すエラーを作る。
 *
 * @param value コマンドの引数の値
 */
function invalidPublishBasePathError(
  value: string,
): DocsPressError
{
  return new DocsPressError(`--publish_base_path は、配信する URL のパス（例：/bucket/aaa/）で指定してください: ${value === '' ? '（空）' : value}`);
}
