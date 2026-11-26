import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DefaultTheme } from 'vitepress';
import { buildSidebar } from '../../src/site/build-sidebar.ts';
import { createWorkDocuments, createWorkDocumentsFromSample } from '../helpers/work-documents.ts';

describe('buildSidebar', () => {
  it('samples/sidebar の並び（samples/sidebar/index.md に書いた、期待する並び）', (context) => {
    const sidebar = buildSidebar(createWorkDocumentsFromSample(context, 'samples/sidebar'));
    assert.deepEqual(
      sidebar.map((item) => item.text),
      [
        '2026',
        'folder-without-title',
        'same-order-a',
        'same-order-b',
        'a-page',
        'b-folder',
        'bool-order',
        'broken',
        'folder-with-excluded',
        'string-order',
        'unclosed',
      ],
    );
  });

  it('ページのタイトルは front matter の title、なければファイル名。見出し（H1）は使わない', (context) => {
    const sidebar = buildSidebar(
      createWorkDocuments(context, {
        'with-title.md': '---\ntitle: 注文 API\n---\n# 見出し\n',
        'without-title.md': '# 見出し\n',
      }),
    );
    assert.deepEqual(sidebar, [
      { text: '注文 API', link: '/with-title' },
      { text: 'without-title', link: '/without-title' },
    ]);
  });

  it('フォルダはセクションになる。index.md があればセクション名は index.md の title で、クリックすると開く', (context) => {
    const sidebar = buildSidebar(
      createWorkDocuments(context, {
        'api/index.md': '---\ntitle: API\n---\n',
        'api/order.md': '# 注文\n',
        'db/index.md': '# title のない index.md\n',
        'db/tables.md': '# テーブル\n',
        'page/top.md': '# トップページ\n',
      }),
    );
    assert.deepEqual(sidebar, [
      { text: 'API', link: '/api/index.md', items: [{ text: 'order', link: '/api/order' }], collapsed: false },
      { text: 'db', link: '/db/index.md', items: [{ text: 'tables', link: '/db/tables' }], collapsed: false },
      { text: 'page', items: [{ text: 'top', link: '/page/top' }], collapsed: false },
    ]);
  });

  it('入れ子のフォルダの、title のない index.md も、セクション名をフォルダ名にする', (context) => {
    const sidebar = buildSidebar(
      createWorkDocuments(context, {
        'api/index.md': '---\ntitle: API\n---\n',
        'api/order/index.md': '# 注文\n',
        'api/order/create.md': '# 注文の作成\n',
      }),
    );
    assert.deepEqual(sidebar[0]?.items, [
      { text: 'order', link: '/api/order/index.md', items: [{ text: 'create', link: '/api/order/create' }], collapsed: false },
    ]);
  });

  it('order を指定したものが先（数値の昇順）、指定のないものは後に名前順。ページとセクションは混ぜて並べる', (context) => {
    const sidebar = buildSidebar(
      createWorkDocuments(context, {
        'c.md': '# c\n',
        'a.md': '# a\n',
        'b/index.md': '---\norder: 2\n---\n',
        'b/page.md': '# page\n',
        'd.md': '---\norder: 1\n---\n',
        'e.md': '---\norder: -1\n---\n',
        'f.md': '---\norder: "0"\n---\n',
        'g.md': '---\ntitle: z\norder: 1.5\n---\n',
      }),
    );
    assert.deepEqual(
      sidebar.map((item) => item.text),
      ['e', 'd', 'z', 'b', 'a', 'c', 'f'],
    );
  });

  it('order が同じなら名前順（タイトルではなく、ファイル名とフォルダ名で比べる）', (context) => {
    const sidebar = buildSidebar(
      createWorkDocuments(context, {
        'b.md': '---\ntitle: A\norder: 1\n---\n',
        'a.md': '---\ntitle: B\norder: 1\n---\n',
      }),
    );
    assert.deepEqual(
      sidebar.map((item) => item.text),
      ['B', 'A'],
    );
  });

  it('セクションの中も同じ規則で並べる', (context) => {
    const sidebar = buildSidebar(
      createWorkDocuments(context, {
        'api/b.md': '# b\n',
        'api/a.md': '# a\n',
        'api/c.md': '---\norder: 1\n---\n',
      }),
    );
    assert.deepEqual(
      (sidebar[0]?.items ?? []).map((item: DefaultTheme.SidebarItem) => item.text),
      ['c', 'a', 'b'],
    );
  });
});
