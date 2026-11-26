import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTextAnchor, findTextAnchor } from '../../src/comments/text-anchor.ts';

describe('createTextAnchor', () => {
  it('範囲の文字列と、前後の文字列を覚える', () => {
    assert.deepEqual(createTextAnchor('在庫の引当処理を行う', { start: 3, end: 7 }), {
      exact: '引当処理',
      prefix: '在庫の',
      suffix: 'を行う',
    });
  });

  it('範囲の両端の空白は除く', () => {
    assert.equal(createTextAnchor('ab \n cd', { start: 2, end: 6 })?.exact, 'c');
  });

  it('空白だけの範囲は null', () => {
    assert.equal(createTextAnchor('a  \n b', { start: 1, end: 4 }), null);
    assert.equal(createTextAnchor('abc', { start: 1, end: 1 }), null);
  });

  it('前後の文字列は 32 文字までにする', () => {
    const anchor = createTextAnchor(`${'あ'.repeat(40)}X${'い'.repeat(40)}`, { start: 40, end: 41 });
    assert.equal(anchor?.prefix, 'あ'.repeat(32));
    assert.equal(anchor?.suffix, 'い'.repeat(32));
  });
});

describe('findTextAnchor', () => {
  it('同じ文字列が複数あるときは、前後の文字列で見分ける', () => {
    const text = '注文の在庫を確認する。入荷の在庫を確認する。';
    const anchor = createTextAnchor(text, { start: 14, end: 16 });
    assert.ok(anchor);
    assert.deepEqual(findTextAnchor(text, anchor), { start: 14, end: 16 });
  });

  it('本文の別の箇所を修正しても、同じ箇所を見つける', () => {
    const anchor = createTextAnchor('前の文。対象の文。後の文。', { start: 4, end: 8 });
    assert.ok(anchor);
    const text = '追加した段落。前の文。対象の文。後の文。';
    const offsets = findTextAnchor(text, anchor);
    assert.ok(offsets);
    assert.equal(text.slice(offsets.start, offsets.end), '対象の文');
    assert.equal(offsets.start, 11);
  });

  it('前後の文字列が変わっていても、選択した文字列があれば見つける', () => {
    assert.deepEqual(findTextAnchor('xx対象yy', { exact: '対象', prefix: '前', suffix: '後' }), { start: 2, end: 4 });
  });

  it('前後の文字列の一致が同じなら、先にある箇所を返す', () => {
    assert.deepEqual(findTextAnchor('aXbaXb', { exact: 'X', prefix: '', suffix: '' }), { start: 1, end: 2 });
  });

  it('重なって出現する文字列も候補にする', () => {
    assert.deepEqual(findTextAnchor('aaa', { exact: 'aa', prefix: 'a', suffix: '' }), { start: 1, end: 3 });
  });

  it('選択した文字列が本文になければ null', () => {
    assert.equal(findTextAnchor('本文', { exact: '削除された文', prefix: '', suffix: '' }), null);
    assert.equal(findTextAnchor('本文', { exact: '', prefix: '', suffix: '' }), null);
  });
});
