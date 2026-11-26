import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { readSiteSettings } from '../../src/site/read-site-settings.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

/**
 * 何も指定しないときの設定
 */
const DEFAULT_SETTINGS = { navigation: { items: [] }, outline: { deepest_heading_level: 6 } };

describe('readSiteSettings', () => {
  it('ファイルがない、空、コメントだけなら、すべて既定値', (context) => {
    assert.deepEqual(readSiteSettings(join(createTemporaryDirectory(context), 'settings.yaml')), DEFAULT_SETTINGS);
    assert.deepEqual(readSettings(context, ''), DEFAULT_SETTINGS);
    assert.deepEqual(readSettings(context, '# コメント\n'), DEFAULT_SETTINGS);
    assert.deepEqual(readSettings(context, 'outline: {}\n'), DEFAULT_SETTINGS);
    assert.deepEqual(readSettings(context, 'navigation: {}\n'), DEFAULT_SETTINGS);
    assert.deepEqual(readSettings(context, 'navigation:\n  items: []\n'), DEFAULT_SETTINGS);
  });

  it('YAML として壊れている', (context) => {
    assert.throws(() => readSettings(context, 'navigation:\n  items:\n    - path: [api\n'), {
      name: 'DocsPressError',
      message: /^_settings\.yaml が YAML として壊れています: /,
    });
  });

  it('トップレベルの形が違う', (context) => {
    assert.throws(() => readSettings(context, '- navigation\n'), { message: '_settings.yaml の （トップレベル） はオブジェクトにしてください' });
    assert.throws(() => readSettings(context, 'outlines: {}\n'), {
      message: '_settings.yaml の outlines は未知の項目です（書き間違いがないか確認してください）',
    });
  });
});

describe('readSiteSettings（navigation）', () => {
  it('書いた順に返す。パスの末尾の「/」は除く', (context) => {
    const settings = readNavigation(
      context,
      '  - path: overview.md\n    text: はじめに\n  - path: api/order/\n    text: 注文API\n  - path: db\n',
    );
    assert.deepEqual(settings, {
      ...DEFAULT_SETTINGS,
      navigation: {
        items: [{ path: 'overview.md', text: 'はじめに' }, { path: 'api/order', text: '注文API' }, { path: 'db', text: null }],
      },
    });
  });

  it('形が違う', (context) => {
    assert.throws(() => readNavigation(context, '  - text: API\n'), { message: '_settings.yaml の navigation.items.0.path がありません' });
    assert.throws(() => readNavigation(context, '  - path: 10\n'), {
      message: '_settings.yaml の navigation.items.0.path は文字列にしてください',
    });
    assert.throws(() => readNavigation(context, '  - path: api\n    title: API\n'), {
      message: '_settings.yaml の navigation.items.0.title は未知の項目です（書き間違いがないか確認してください）',
    });
  });

  it('公開するフォルダからの相対パスでない', (context) => {
    for (const path of ['/api', '../other', 'api/../db', './api', 'api//order']) {
      assert.throws(() => readNavigation(context, `  - path: db\n  - path: ${path}\n`), {
        message: new RegExp(
          `^_settings\\.yaml の navigation\\.items の 2 番目の path（${escapeRegularExpression(path)}）は、公開するフォルダからの相対パスを`,
        ),
      });
    }
  });

  it('公開されないパス', (context) => {
    assert.throws(() => readNavigation(context, '  - path: _wip\n'), {
      message:
        '_settings.yaml の navigation.items の 1 番目の path（_wip）は公開されません（名前が「_」か「.」で始まるファイルとフォルダは公開しません）',
    });
    assert.throws(() => readNavigation(context, '  - path: api/.hidden.md\n'), { message: /（api\/\.hidden\.md）は公開されません/ });
  });

  it('index.md は指定できない', (context) => {
    assert.throws(() => readNavigation(context, '  - path: index.md\n'), {
      message: '_settings.yaml の navigation.items の 1 番目の path（index.md）は指定できません（トップページはヘッダーに出しません）',
    });
    assert.throws(() => readNavigation(context, '  - path: api/index.md\n'), {
      message: '_settings.yaml の navigation.items の 1 番目の path（api/index.md）ではなく、フォルダ（api）を指定してください',
    });
  });

  it('同じパスを 2 回書いた（末尾の「/」の違いは同じとみなす）', (context) => {
    assert.throws(() => readNavigation(context, '  - path: api\n  - path: db\n  - path: api/\n'), {
      message: '_settings.yaml の navigation.items の 3 番目の path（api）は、ほかの項目と同じパスです',
    });
  });
});

describe('readSiteSettings（outline）', () => {
  it('deepest_heading_level を読む（1〜6）', (context) => {
    for (const level of [1, 4, 6]) {
      assert.deepEqual(readSettings(context, `outline:\n  deepest_heading_level: ${level}\n`), {
        navigation: { items: [] },
        outline: { deepest_heading_level: level },
      });
    }
  });

  it('1〜6 の整数でない', (context) => {
    for (const value of ['0', '7', '2.5', 'h3', '[1, 4]', 'deep']) {
      assert.throws(() => readSettings(context, `outline:\n  deepest_heading_level: ${value}\n`), {
        message: '_settings.yaml の outline.deepest_heading_level は 1 から 6 の整数にしてください',
      });
    }
  });

  it('未知の項目', (context) => {
    assert.throws(() => readSettings(context, 'outline:\n  level: 4\n'), {
      message: '_settings.yaml の outline.level は未知の項目です（書き間違いがないか確認してください）',
    });
  });
});

/**
 * 内容を一時フォルダの設定ファイルに書き、readSiteSettings で読む。
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param content _settings.yaml の内容
 */
function readSettings(
  context: TestContext,
  content: string,
): ReturnType<typeof readSiteSettings>
{
  const directory = createTemporaryDirectory(context);
  writeFiles(directory, { 'settings.yaml': content });
  return readSiteSettings(join(directory, 'settings.yaml'));
}

/**
 * navigation.items の下（各行の先頭に 2 文字の字下げを付けたもの）だけを書いた設定を読む
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param items navigation.items の下に書く内容
 */
function readNavigation(
  context: TestContext,
  items: string,
): ReturnType<typeof readSiteSettings>
{
  return readSettings(context, `navigation:\n  items:\n${items.replace(/^/gm, '  ').replace(/ +$/, '')}`);
}

/**
 * 文字列の中の正規表現の記号を、文字としてそのまま合うようにエスケープする。
 *
 * @param text 正規表現の中にそのまま書く文字列
 */
function escapeRegularExpression(
  text: string,
): string
{
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
