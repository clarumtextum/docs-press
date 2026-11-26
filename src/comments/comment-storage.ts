// コメントをブラウザの localStorage に読み書きする。
// 読むたびに形を確かめる。localStorage の中身は利用者が変えられ、古い版のものが残っていることもあるため。
// zod は使わない。テーマのバンドルに入れると、すべてのページの読み込みが増え、build に Rollup の警告も出るため。
import type { TextAnchor } from './text-anchor.ts';

const STORAGE_KEY_PREFIX = 'docs-press.comments.v1:';

export interface ReviewComment {
  id: string;
  /**
   * 公開するフォルダからの md の相対パス（例：guide/order.md）
   */
  pagePath: string;
  body: string;
  /**
   * 作成日時（ISO 8601）
   */
  createdAt: string;
  anchor: TextAnchor;
}

export type CommentStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * 同じドメインで別のサイト（本番と PR ごとのプレビューなど）を配信していても混ざらないよう、VitePress の base ごとに分ける
 *
 * @param base VitePress の base（例：/docs/press/main/）
 */
export function commentStorageKey(
  base: string,
): string
{
  return `${STORAGE_KEY_PREFIX}${base}`;
}

/**
 * 保存されているコメントを読む。
 *
 * @param storage コメントを保存する場所（ブラウザでは localStorage）
 * @param key コメントを保存するキー
 * @returns 保存されているコメント。JSON として壊れていれば空で、形の合わないコメントは除く
 */
export function readComments(
  storage: CommentStorage,
  key: string,
): ReviewComment[]
{
  const stored = storage.getItem(key);
  if (stored === null) {
    return [];
  }
  const parsed = parseJson(stored);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter(isReviewComment);
}

/**
 * 別のタブで増えたコメントを消さないよう、書き込む直前に読み直す。
 *
 * @param storage コメントを保存する場所（ブラウザでは localStorage）
 * @param key コメントを保存するキー
 * @param comment 追加するコメント
 * @throws 容量の上限を超えたときなど、localStorage に書き込めない場合
 */
export function addComment(
  storage: CommentStorage,
  key: string,
  comment: ReviewComment,
): void
{
  storage.setItem(key, JSON.stringify([...readComments(storage, key), comment]));
}

/**
 * id のコメントを削除する。
 *
 * @param storage コメントを保存する場所（ブラウザでは localStorage）
 * @param key コメントを保存するキー
 * @param id 削除するコメントの id
 * @throws localStorage に書き込めない場合
 */
export function removeComment(
  storage: CommentStorage,
  key: string,
  id: string,
): void
{
  storage.setItem(key, JSON.stringify(readComments(storage, key).filter((comment) => comment.id !== id)));
}

/**
 * 保存されていた値が、コメントの形（id・pagePath・body・createdAt と位置の情報）かを確かめる。
 *
 * @param value 保存されていた 1 つのコメント
 */
function isReviewComment(
  value: unknown,
): value is ReviewComment
{
  return hasStringValues(value, ['id', 'pagePath', 'body', 'createdAt']) && isTextAnchor(value.anchor);
}

/**
 * 値が、コメントの位置の情報の形（exact・prefix・suffix）かを確かめる。
 *
 * @param value コメントの位置の情報
 */
function isTextAnchor(
  value: unknown,
): value is TextAnchor
{
  return hasStringValues(value, ['exact', 'prefix', 'suffix']);
}

/**
 * 値がオブジェクトで、keys のすべての値が文字列かを確かめる。
 *
 * @param value 確かめる値
 * @param keys 値が文字列であるべきキー
 */
function hasStringValues(
  value: unknown,
  keys: readonly string[],
): value is Record<string, unknown>
{
  return isRecord(value) && keys.every((key) => typeof value[key] === 'string');
}

/**
 * 値が null でないオブジェクトかを確かめる。
 *
 * @param value 確かめる値
 */
function isRecord(
  value: unknown,
): value is Record<string, unknown>
{
  return typeof value === 'object' && value !== null;
}

/**
 * 文字列を JSON として読む。読めなければ null を返す。
 *
 * @param text 保存されていた文字列
 */
function parseJson(
  text: string,
): unknown
{
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
}
