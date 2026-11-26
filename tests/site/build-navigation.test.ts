import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildNavigation } from '../../src/site/build-navigation.ts';
import { createWorkDocuments } from '../helpers/work-documents.ts';

/**
 * 指定（_settings.yaml の navigation）のテストで使う公開するフォルダ
 */
const SPECIFIED_DOCUMENTS = {
  'index.md': '---\ntitle: 注文システム\n---\n',
  'overview.md': '---\ntitle: 概要\n---\n',
  'glossary.md': '# 用語集\n',
  'api/index.md': '---\ntitle: API\n---\n',
  'api/common.md': '# 共通\n',
  'api/order/index.md': '---\ntitle: 注文API\n---\n',
  'api/order/create.md': '# 作成\n',
  'db/tables.md': '# テーブル\n',
  'img/system.svg': '<svg/>',
};

describe('buildNavigation', () => {
  it('ヘッダーには 1 階層目の項目を、サイドバーの 1 階層目と同じ順で出す', (context) => {
    const navigation = buildNavigation(
      createWorkDocuments(context, {
        'index.md': '---\ntitle: 注文システム\n---\n',
        'overview.md': '---\ntitle: 概要\norder: 1\n---\n',
        'api/index.md': '---\ntitle: API\norder: 2\n---\n',
        'api/common.md': '# 共通\n',
        'db/tables.md': '# テーブル\n',
      }),
      [],
    );
    assert.deepEqual(navigation.nav, [
      { text: '概要', link: '/overview', activeMatch: '^/overview$' },
      { text: 'API', link: '/api/index.md', activeMatch: '^/api/' },
      // index.md のないセクションは、サイドバーの並びで最初のページを開く
      { text: 'db', link: '/db/tables', activeMatch: '^/db/' },
    ]);
  });

  it('サイドバーは 1 階層目ごとに分け、先頭にリンクではない見出しを置く', (context) => {
    const navigation = buildNavigation(
      createWorkDocuments(context, {
        'index.md': '---\ntitle: 注文システム\n---\n',
        'overview.md': '---\ntitle: 概要\n---\n',
        'api/index.md': '---\ntitle: API\n---\n',
        'api/common.md': '# 共通\n',
      }),
      [],
    );
    assert.deepEqual(navigation.sidebar, {
      // トップページと 1 階層目のページは、見出しだけを出す
      '/index.md': [{ text: '注文システム', items: [] }],
      '/api/': [{ text: 'API', items: [{ text: 'common', link: '/api/common' }] }],
      '/overview.md': [{ text: '概要', items: [] }],
    });
  });

  it('セクションのリンク先は、入れ子のセクションの中も含めて、サイドバーの並びで最初のページ', (context) => {
    const navigation = buildNavigation(
      createWorkDocuments(context, {
        'api/order/index.md': '---\norder: 1\n---\n',
        'api/order/create.md': '# 作成\n',
        'api/z.md': '# z\n',
      }),
      [],
    );
    assert.deepEqual(navigation.nav, [{ text: 'api', link: '/api/order/index.md', activeMatch: '^/api/' }]);
  });

  it('トップページ（index.md）がなければ、トップページのサイドバーは作らない', (context) => {
    const navigation = buildNavigation(createWorkDocuments(context, { 'overview.md': '# 概要\n' }), []);
    assert.deepEqual(Object.keys(navigation.sidebar), ['/overview.md']);
  });

  it('選択中にするパスの正規表現では、ファイル名の記号を文字として扱う', (context) => {
    const navigation = buildNavigation(createWorkDocuments(context, { 'v1.0+.md': '# v1.0+\n' }), []);
    const activeMatch = new RegExp(navigation.nav[0]?.activeMatch ?? '');
    assert.equal(activeMatch.test('/v1.0+'), true);
    assert.equal(activeMatch.test('/v1x0'), false);
  });
});

describe('buildNavigation（ヘッダーの項目の指定があるとき）', () => {
  it('ヘッダーには指定した項目だけを、指定した順で出す。text がなければサイドバーと同じ名前', (context) => {
    const navigation = buildNavigation(createWorkDocuments(context, SPECIFIED_DOCUMENTS), [
      { path: 'overview.md', text: 'はじめに' },
      { path: 'api', text: null },
      { path: 'api/order', text: '注文' },
      { path: 'db', text: 'データベース' },
    ]);
    assert.deepEqual(navigation.nav, [
      { text: 'はじめに', link: '/overview', activeMatch: '^/overview$' },
      // 中にほかの項目（api/order）があるフォルダは、そのパスを選択中にしない
      { text: 'API', link: '/api/index.md', activeMatch: '^/api/(?!order/)' },
      { text: '注文', link: '/api/order/index.md', activeMatch: '^/api/order/' },
      { text: 'データベース', link: '/db/tables', activeMatch: '^/db/' },
    ]);
  });

  it('サイドバーは指定した項目ごとに作り、どの項目にも含まれないページには 1 階層目のサイドバーを出す', (context) => {
    const navigation = buildNavigation(createWorkDocuments(context, SPECIFIED_DOCUMENTS), [
      { path: 'api/order', text: '注文' },
      { path: 'db', text: 'データベース' },
    ]);
    assert.deepEqual(navigation.sidebar, {
      '/index.md': [{ text: '注文システム', items: [] }],
      '/overview.md': [{ text: '概要', items: [] }],
      '/glossary.md': [{ text: 'glossary', items: [] }],
      // api/order の外のページ（api/common）は、1 階層目の api のサイドバー（api/order も含む）
      '/api/': [
        {
          text: 'API',
          items: [
            { text: 'common', link: '/api/common' },
            { text: '注文API', link: '/api/order/index.md', collapsed: false, items: [{ text: 'create', link: '/api/order/create' }] },
          ],
        },
      ],
      '/api/order/': [{ text: '注文', items: [{ text: 'create', link: '/api/order/create' }] }],
      // 1 階層目と同じキーは、指定した項目のもので上書きする
      '/db/': [{ text: 'データベース', items: [{ text: 'tables', link: '/db/tables' }] }],
    });
  });

  it('入れ子のフォルダの中のページも指定できる', (context) => {
    const navigation = buildNavigation(createWorkDocuments(context, SPECIFIED_DOCUMENTS), [
      { path: 'api', text: null },
      { path: 'api/order/create.md', text: '注文の作成' },
    ]);
    assert.deepEqual(navigation.nav, [
      { text: 'API', link: '/api/index.md', activeMatch: '^/api/(?!order/create$)' },
      { text: '注文の作成', link: '/api/order/create', activeMatch: '^/api/order/create$' },
    ]);
    assert.deepEqual(navigation.sidebar['/api/order/create.md'], [{ text: '注文の作成', items: [] }]);
  });

  it('選択中にするのは、開いているページを含む、パスのいちばん長い項目だけ', (context) => {
    const navigation = buildNavigation(createWorkDocuments(context, SPECIFIED_DOCUMENTS), [
      { path: 'api', text: null },
      { path: 'api/order', text: null },
      { path: 'api/common.md', text: null },
    ]);
    /**
     * ナビゲーションの項目のうち、activeMatch がパスに合うものの名前を返す。
     *
     * @param path VitePress が比べるページのパス
     */
    function activeItems(
      path: string,
    ): string[]
    {
      return navigation.nav.filter((item) => new RegExp(item.activeMatch ?? '').test(path)).map((item) => item.text);
    }
    // VitePress は、page.relativePath の先頭に / を付け、末尾の .md（index.md なら index.md）を除いたものと比べる
    assert.deepEqual(activeItems('/api/'), ['API']);
    assert.deepEqual(activeItems('/api/common'), ['common']);
    assert.deepEqual(activeItems('/api/order/'), ['注文API']);
    assert.deepEqual(activeItems('/api/order/create'), ['注文API']);
  });

  it('指定したパスがページやフォルダでなければ、エラーにする', (context) => {
    const workDocuments = createWorkDocuments(context, SPECIFIED_DOCUMENTS);
    const cases = [
      { path: 'api/ordr', message: '_settings.yaml の navigation.items の 2 番目の path（api/ordr）が見つかりません' },
      { path: 'img/system.svg', message: '_settings.yaml の navigation.items の 2 番目の path（img/system.svg）は、フォルダか md のページを指定してください' },
      { path: 'img', message: '_settings.yaml の navigation.items の 2 番目の path（img）は、中に公開するページのないフォルダです' },
    ];
    for (const { path, message } of cases) {
      assert.throws(() => buildNavigation(workDocuments, [{ path: 'api', text: null }, { path, text: null }]), { name: 'DocsPressError', message });
    }
  });
});
