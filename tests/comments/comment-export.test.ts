import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatCommentsAsJson, formatCommentsAsMarkdown } from '../../src/comments/comment-export.ts';
import type { ReviewComment } from '../../src/comments/comment-storage.ts';

const EXPORTED_AT = '2026-11-10T12:00:00.000Z';

/**
 * テストで使うコメントを作る。
 *
 * @param pagePath コメントを付けたページの md の相対パス
 * @param createdAt 作成した日時（ISO 8601）
 * @param exact 選択した文字列
 * @param body コメントの本文
 */
function createComment(
  pagePath: string,
  createdAt: string,
  exact: string,
  body: string,
): ReviewComment
{
  return { id: createdAt, pagePath, body, createdAt, anchor: { exact, prefix: '', suffix: '' } };
}

describe('formatCommentsAsMarkdown', () => {
  it('ページのパスの順にまとめ、ページの中は作成した順に並べる', () => {
    const markdown = formatCommentsAsMarkdown(
      [
        createComment('b.md', '2026-11-10T03:00:00.000Z', 'B', 'B のコメント'),
        createComment('a.md', '2026-11-10T02:00:00.000Z', '後', '後のコメント'),
        createComment('a.md', '2026-11-10T01:00:00.000Z', '先', '先のコメント'),
      ],
      EXPORTED_AT,
      (dateTime) => dateTime,
    );
    assert.equal(
      markdown,
      [
        '# コメント（3 件）',
        '',
        '出力日時：2026-11-10T12:00:00.000Z',
        '',
        '## a.md',
        '',
        '> 先',
        '',
        '先のコメント',
        '',
        '（2026-11-10T01:00:00.000Z）',
        '',
        '> 後',
        '',
        '後のコメント',
        '',
        '（2026-11-10T02:00:00.000Z）',
        '',
        '## b.md',
        '',
        '> B',
        '',
        'B のコメント',
        '',
        '（2026-11-10T03:00:00.000Z）',
        '',
      ].join('\n'),
    );
  });

  it('複数行の選択は、すべての行を引用にする', () => {
    const markdown = formatCommentsAsMarkdown([createComment('a.md', '2026-11-10T01:00:00.000Z', '1 行目\n2 行目', '本文')], EXPORTED_AT, (dateTime) => dateTime);
    assert.match(markdown, /> 1 行目\n> 2 行目/);
  });

  it('日時は、渡した関数で人が読む形にする', () => {
    const markdown = formatCommentsAsMarkdown([createComment('a.md', '2026-11-10T01:00:00.000Z', '選択', '本文')], EXPORTED_AT, (dateTime) => `<${dateTime}>`);
    assert.match(markdown, /出力日時：<2026-11-10T12:00:00\.000Z>/);
    assert.match(markdown, /（<2026-11-10T01:00:00\.000Z>）/);
  });
});

describe('formatCommentsAsJson', () => {
  it('版と出力日時を付け、作成した順に並べる', () => {
    const first = createComment('b.md', '2026-11-10T01:00:00.000Z', '先', '先のコメント');
    const second = createComment('a.md', '2026-11-10T02:00:00.000Z', '後', '後のコメント');
    assert.deepEqual(JSON.parse(formatCommentsAsJson([second, first], EXPORTED_AT)), {
      version: 1,
      exportedAt: EXPORTED_AT,
      comments: [first, second],
    });
  });
});
