import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addComment,
  type CommentStorage,
  commentStorageKey,
  readComments,
  removeComment,
  type ReviewComment,
} from '../../src/comments/comment-storage.ts';

const KEY = commentStorageKey('/docs/');

/**
 * テストで使う、メモリーの上だけで値を持つ保存先を作る。
 *
 * @param initial 最初から保存されている値（キーと値）
 */
function createStorage(
  initial: Record<string, string> = {},
): CommentStorage
{
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

/**
 * テストで使うコメントを作る。
 *
 * @param id コメントの id
 */
function createComment(
  id: string,
): ReviewComment
{
  return {
    id,
    pagePath: 'guide/order.md',
    body: `本文 ${id}`,
    createdAt: '2026-11-10T00:00:00.000Z',
    anchor: { exact: '注文', prefix: '', suffix: '' },
  };
}

describe('commentStorageKey', () => {
  it('base ごとに別のキーにする', () => {
    assert.notEqual(commentStorageKey('/docs/main/'), commentStorageKey('/docs/preview/pr-1/'));
  });
});

describe('readComments', () => {
  it('保存がなければ空', () => {
    assert.deepEqual(readComments(createStorage(), KEY), []);
  });

  it('JSON として壊れている、または配列でなければ空', () => {
    assert.deepEqual(readComments(createStorage({ [KEY]: '{broken' }), KEY), []);
    assert.deepEqual(readComments(createStorage({ [KEY]: '{"id":"a"}' }), KEY), []);
  });

  it('形の合わないコメントだけを除く', () => {
    const stored = JSON.stringify([createComment('a'), { id: 'b' }, 'c']);
    assert.deepEqual(readComments(createStorage({ [KEY]: stored }), KEY), [createComment('a')]);
  });
});

describe('addComment と removeComment', () => {
  it('追加したコメントを読める', () => {
    const storage = createStorage();
    addComment(storage, KEY, createComment('a'));
    addComment(storage, KEY, createComment('b'));
    assert.deepEqual(readComments(storage, KEY), [createComment('a'), createComment('b')]);
  });

  it('指定したコメントだけを消す', () => {
    const storage = createStorage();
    addComment(storage, KEY, createComment('a'));
    addComment(storage, KEY, createComment('b'));
    removeComment(storage, KEY, 'a');
    assert.deepEqual(readComments(storage, KEY), [createComment('b')]);
  });

  it('書き込めないときは例外を出す', () => {
    const storage: CommentStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
    };
    assert.throws(() => addComment(storage, KEY, createComment('a')), /quota/);
  });
});
