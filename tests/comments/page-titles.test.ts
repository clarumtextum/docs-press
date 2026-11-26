import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectPageTitles } from '../../src/comments/page-titles.ts';

describe('collectPageTitles', () => {
  it('パスごとのサイドバーから、ページの表示名を集める（入れ子の項目と、.md 付きのリンクも）', () => {
    const titles = collectPageTitles(
      {
        '/design/': [{ text: '設計', items: [{ text: 'PoC 計画', link: '/design/poc-plan' }] }],
        '/samples/': [
          {
            text: 'サンプル',
            items: [{ text: '図の確認', link: '/samples/diagrams/index.md', items: [{ text: 'Mermaid', link: '/samples/diagrams/mermaid' }] }],
          },
        ],
      },
      undefined,
    );
    assert.deepEqual(Object.fromEntries(titles), {
      'design/poc-plan.md': 'PoC 計画',
      'samples/diagrams/index.md': '図の確認',
      'samples/diagrams/mermaid.md': 'Mermaid',
    });
  });

  it('SidebarMulti の base をリンクの前に付ける', () => {
    const titles = collectPageTitles({ '/guide/': { base: '/guide/', items: [{ text: '注文', link: 'order' }] } }, undefined);
    assert.equal(titles.get('guide/order.md'), '注文');
  });

  it('ヘッダーの項目も使うが、サイドバーの名前を優先する', () => {
    const titles = collectPageTitles([{ text: '目次', link: '/guide/' }], [
      { text: 'ガイド', link: '/guide/' },
      { text: 'README', link: '/readme' },
      { text: 'その他', items: [{ text: '用語集', link: '/glossary#a' }] },
    ]);
    assert.deepEqual(Object.fromEntries(titles), { 'guide/index.md': '目次', 'readme.md': 'README', 'glossary.md': '用語集' });
  });

  it('サイトの外へのリンクと、リンクのない項目は使わない', () => {
    const titles = collectPageTitles([{ text: '外', link: 'https://example.com/' }, { text: '見出しだけ' }], undefined);
    assert.equal(titles.size, 0);
  });
});
