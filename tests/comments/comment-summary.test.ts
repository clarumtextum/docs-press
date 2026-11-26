import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ReviewComment } from '../../src/comments/comment-storage.ts';
import { countCommentsByPage } from '../../src/comments/comment-summary.ts';

/**
 * テストで使うコメントを作る。
 *
 * @param pagePath コメントを付けたページの md の相対パス
 */
function createComment(
  pagePath: string,
): ReviewComment
{
  return { id: pagePath, pagePath, body: '本文', createdAt: '2026-11-10T00:00:00.000Z', anchor: { exact: 'a', prefix: '', suffix: '' } };
}

describe('countCommentsByPage', () => {
  it('ページごとの数を、パスの順に返す', () => {
    const counts = countCommentsByPage([createComment('b.md'), createComment('a/index.md'), createComment('b.md')]);
    assert.deepEqual([...counts], [
      ['a/index.md', 1],
      ['b.md', 2],
    ]);
  });

  it('コメントがなければ空', () => {
    assert.equal(countCommentsByPage([]).size, 0);
  });
});
