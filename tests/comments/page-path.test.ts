import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pagePathFromUrlPath, pageUrlPath } from '../../src/comments/page-path.ts';

describe('pagePathFromUrlPath', () => {
  it('URL のパスを、base からの md の相対パスにする', () => {
    assert.equal(pagePathFromUrlPath('/docs/guide/order.html', '/docs/'), 'guide/order.md');
    assert.equal(pagePathFromUrlPath('/guide/order', '/'), 'guide/order.md');
  });

  it('.md で終わるパス（VitePress の設定のリンク）は、そのまま md の相対パスにする', () => {
    assert.equal(pagePathFromUrlPath('/guide/index.md', '/'), 'guide/index.md');
  });

  it('/ で終わるパスは index.md にする', () => {
    assert.equal(pagePathFromUrlPath('/docs/', '/docs/'), 'index.md');
    assert.equal(pagePathFromUrlPath('/docs/guide/', '/docs/'), 'guide/index.md');
  });

  it('エンコードされた文字を戻す', () => {
    assert.equal(pagePathFromUrlPath('/%E6%B3%A8%E6%96%87.html', '/'), '注文.md');
  });

  it('base の外のパスと、壊れたパスは null', () => {
    assert.equal(pagePathFromUrlPath('/other/page.html', '/docs/'), null);
    assert.equal(pagePathFromUrlPath('/%E6.html', '/'), null);
  });
});

describe('pageUrlPath', () => {
  it('md の相対パスを、base を除いた URL のパスにする', () => {
    assert.equal(pageUrlPath('guide/order.md', false), '/guide/order.html');
    assert.equal(pageUrlPath('guide/order.md', true), '/guide/order');
  });

  it('index.md はフォルダのパスにする', () => {
    assert.equal(pageUrlPath('index.md', false), '/');
    assert.equal(pageUrlPath('guide/index.md', false), '/guide/');
  });

  it('URL に使えない文字はエンコードし、pagePathFromUrlPath で元に戻る', () => {
    const urlPath = pageUrlPath('設計/注文 一覧.md', false);
    assert.equal(urlPath, '/%E8%A8%AD%E8%A8%88/%E6%B3%A8%E6%96%87%20%E4%B8%80%E8%A6%A7.html');
    assert.equal(pagePathFromUrlPath(urlPath, '/'), '設計/注文 一覧.md');
  });
});
