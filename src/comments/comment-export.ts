// コメントを、他の人に共有するファイル（Markdown と JSON）の中身にする。
import type { ReviewComment } from './comment-storage.ts';

const EXPORT_FORMAT_VERSION = 1;

/**
 * ページごと（パスの順）にまとめ、ページの中は作成した順に並べる。
 *
 * @param comments 出力するコメント
 * @param exportedAt 出力した日時（ISO 8601）
 * @param formatDateTime 日時（ISO 8601）を、人が読む形にする関数
 */
export function formatCommentsAsMarkdown(
  comments: readonly ReviewComment[],
  exportedAt: string,
  formatDateTime: (dateTime: string) => string,
): string
{
  const pagePaths = [...new Set(comments.map((comment) => comment.pagePath))].sort();
  const pages = pagePaths.map((pagePath) => {
    const pageComments = sortByCreatedAt(comments.filter((comment) => comment.pagePath === pagePath));
    return [`## ${pagePath}`, ...pageComments.map((comment) => formatCommentAsMarkdown(comment, formatDateTime))].join('\n\n');
  });
  return `${[`# コメント（${comments.length} 件）`, `出力日時：${formatDateTime(exportedAt)}`, ...pages].join('\n\n')}\n`;
}

/**
 * コメントを JSON の文字列にする。コメントは作成した順に並べる。
 *
 * @param comments 出力するコメント
 * @param exportedAt 出力した日時（ISO 8601）
 */
export function formatCommentsAsJson(
  comments: readonly ReviewComment[],
  exportedAt: string,
): string
{
  return `${JSON.stringify({ version: EXPORT_FORMAT_VERSION, exportedAt, comments: sortByCreatedAt(comments) }, null, 2)}\n`;
}

/**
 * 1 つのコメントを、選択した文字列の引用、本文、作成した日時の Markdown にする。
 *
 * @param comment 出力するコメント
 * @param formatDateTime 日時（ISO 8601）を、人が読む形にする関数
 */
function formatCommentAsMarkdown(
  comment: ReviewComment,
  formatDateTime: (dateTime: string) => string,
): string
{
  const quote = comment.anchor.exact
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return `${quote}\n\n${comment.body}\n\n（${formatDateTime(comment.createdAt)}）`;
}

/**
 * コメントを作成した順（古い順）に並べた、新しい配列を返す。
 *
 * @param comments 並べるコメント
 */
function sortByCreatedAt(
  comments: readonly ReviewComment[],
): ReviewComment[]
{
  return comments.toSorted((left, right) => left.createdAt.localeCompare(right.createdAt));
}
