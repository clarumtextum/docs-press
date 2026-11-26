import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LOCAL_SEARCH_OPTIONS, tokenizeJapanese } from '../../src/search/local-search-options.ts';

describe('tokenizeJapanese', () => {
  it('記号と空白は語に含めない', () => {
    assert.deepEqual(tokenizeJapanese('Order API, v2 (beta)!'), ['Order', 'API', 'v2', 'beta']);
    assert.deepEqual(tokenizeJapanese('「」、。・ '), []);
  });

  it('日本語の文を、文の途中の語でも見つかるよう、複数の語に分ける', () => {
    const tokens = tokenizeJapanese('在庫の引当処理を行う。');
    assert.ok(tokens.length > 1);
    assert.ok(tokens.includes('在庫'));
    // 分けた語をつなぐと、記号を除いた元の文になる
    assert.equal(tokens.join(''), '在庫の引当処理を行う');
  });

  it('関数の外を参照しない（VitePress がソースの文字列としてブラウザに渡すため）', () => {
    const copied: unknown = new Function(`return (${tokenizeJapanese.toString()})`)();
    assert.ok(typeof copied === 'function');
    assert.deepEqual(copied('在庫の引当処理を行う。Order API'), tokenizeJapanese('在庫の引当処理を行う。Order API'));
  });
});

describe('LOCAL_SEARCH_OPTIONS', () => {
  it('索引を作るときと検索するときに tokenizeJapanese で分け、空白で区切った語は AND で検索する', () => {
    assert.equal(LOCAL_SEARCH_OPTIONS.miniSearch?.options?.tokenize, tokenizeJapanese);
    assert.equal(LOCAL_SEARCH_OPTIONS.miniSearch?.searchOptions?.combineWith, 'AND');
  });
});
