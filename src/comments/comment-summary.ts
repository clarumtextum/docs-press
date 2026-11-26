// ページごとのコメントの数を数える（サイドバーの件数と、パネルの「全ページ」の一覧に使う）。
import type { ReviewComment } from './comment-storage.ts';

/**
 * コメントの数をページごとに数える。
 *
 * @param comments 数えるコメント
 * @returns md の相対パスから、そのページのコメントの数へのマップ（パスの順）。コメントのないページは含まない
 */
export function countCommentsByPage(
  comments: readonly ReviewComment[],
): Map<string, number>
{
  const counts = new Map<string, number>();
  for (const pagePath of comments.map((comment) => comment.pagePath).sort()) {
    counts.set(pagePath, (counts.get(pagePath) ?? 0) + 1);
  }
  return counts;
}
