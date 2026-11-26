// サイトの設定（公開するフォルダの直下の _settings.yaml）を読む。書き方は README の「サイトの設定」を参照。
// ここではファイルの中だけで分かる誤り（形、パスの書き方、重複）を確かめる。ヘッダーの項目のパスが公開するフォルダにあるかどうかは
// build-navigation.ts で確かめる。
import { existsSync, readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { YAMLParseError, parse } from 'yaml';
import * as z from 'zod';
import { isExcludedPath } from '../documents/copy-documents.ts';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { nonEmptyString, optionalValue, parseOptions } from '../options/parse-options.ts';

/**
 * 公開するフォルダの直下に置く、サイトの設定のファイル名
 */
export const SITE_SETTINGS_FILE = '_settings.yaml';

const INDEX_FILE = 'index.md';

/**
 * 見出しのいちばん浅い階層（h1）。目次にはここから出す
 */
const SHALLOWEST_HEADING_LEVEL = 1;

/**
 * 見出しのいちばん深い階層（h6）。outline.deepest_heading_level を省いたときの値
 */
const DEEPEST_HEADING_LEVEL = 6;

const HEADING_LEVEL_MESSAGE = `は ${SHALLOWEST_HEADING_LEVEL} から ${DEEPEST_HEADING_LEVEL} の整数にしてください`;

const navigationItemSchema = z.strictObject({
  /**
   * 公開するフォルダからの相対パス。読んだ後は、末尾の「/」を除いたもの
   */
  path: nonEmptyString(),
  /**
   * ヘッダーとサイドバーの見出しに出す名前
   */
  text: optionalValue(nonEmptyString()),
});

const siteSettingsSchema = z.strictObject({
  /**
   * ヘッダーの項目の指定
   */
  navigation: z
    .strictObject({
      /**
       * ヘッダーの項目。空（既定値）なら、1 階層目の項目（ページとセクション）を出す
       */
      items: z.array(navigationItemSchema).default([]),
    })
    .prefault({}),
  /**
   * ページの右の目次（VitePress の outline）
   */
  outline: z
    .strictObject({
      /**
       * 目次に出す、いちばん深い見出しの階層。h1 からこの階層までを出す
       */
      deepest_heading_level: z
        .int({ error: HEADING_LEVEL_MESSAGE })
        .min(SHALLOWEST_HEADING_LEVEL, { error: HEADING_LEVEL_MESSAGE })
        .max(DEEPEST_HEADING_LEVEL, { error: HEADING_LEVEL_MESSAGE })
        .default(DEEPEST_HEADING_LEVEL),
    })
    .prefault({}),
});

/**
 * ヘッダーの 1 つの項目の指定
 */
export type NavigationItemSetting = z.infer<typeof navigationItemSchema>;

/**
 * サイトの設定。省いた項目は既定値にする
 */
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

/**
 * サイトの設定を読む。
 *
 * @param filePath 設定のファイル（作業フォルダにコピーしたもの）の絶対パス
 * @returns ファイルがない、または空なら、すべて既定値の設定
 * @throws DocsPressError YAML として壊れている、形が違う、ヘッダーの項目のパスの書き方が正しくない、同じパスを 2 回書いた場合
 */
export function readSiteSettings(
  filePath: string,
): SiteSettings
{
  const data = existsSync(filePath) ? (parseYaml(readFileSync(filePath, 'utf8')) ?? {}) : {};
  const settings = parseOptions(siteSettingsSchema, data, '', SITE_SETTINGS_FILE);
  const items = settings.navigation.items.map((item, index) => ({ ...item, path: normalizedPath(item.path, index) }));
  items.forEach((item, index) => {
    if (items.findIndex((other) => other.path === item.path) !== index) {
      throw navigationItemError(index, item.path, 'は、ほかの項目と同じパスです');
    }
  });
  return { ...settings, navigation: { items } };
}

/**
 * ヘッダーの 1 つの項目の誤りを表すエラー。
 *
 * @param index navigation.items の中での位置（0 から）。メッセージでは 1 から数える
 * @param path 指定されたパス
 * @param reason パスに続ける、誤りの理由（例：「が見つかりません」）
 */
export function navigationItemError(
  index: number,
  path: string,
  reason: string,
): DocsPressError
{
  return new DocsPressError(`${SITE_SETTINGS_FILE} の navigation.items の ${index + 1} 番目の path（${path}）${reason}`);
}

/**
 * _settings.yaml の内容を YAML として読む。
 *
 * @param text _settings.yaml の内容
 */
function parseYaml(
  text: string,
): unknown
{
  try {
    return parse(text);
  } catch (error) {
    if (error instanceof YAMLParseError) {
      throw new DocsPressError(`${SITE_SETTINGS_FILE} が YAML として壊れています: ${error.message}`);
    }
    throw error;
  }
}

/**
 * 末尾の「/」を除き、公開するフォルダの中の、公開されるフォルダか md のページを指すパスかを確かめる
 *
 * @param path 指定されたパス
 * @param index navigation.items の中での位置（0 から）。エラーメッセージに出す
 * @throws DocsPressError 公開されるフォルダか md のページを指すパスでない場合
 */
function normalizedPath(
  path: string,
  index: number,
): string
{
  const normalized = path.replace(/\/+$/, '');
  const names = normalized.split('/');
  if (normalized.startsWith('/') || names.some((name) => name === '' || name === '.' || name === '..')) {
    throw navigationItemError(
      index,
      path,
      'は、公開するフォルダからの相対パスを「/」で区切って書いてください（先頭の「/」、「.」、「..」、空の部分は使えません）',
    );
  }
  if (isExcludedPath(names.join(sep))) {
    throw navigationItemError(index, path, 'は公開されません（名前が「_」か「.」で始まるファイルとフォルダは公開しません）');
  }
  if (names.at(-1) === INDEX_FILE) {
    const folder = names.slice(0, -1).join('/');
    throw navigationItemError(
      index,
      path,
      folder === '' ? 'は指定できません（トップページはヘッダーに出しません）' : `ではなく、フォルダ（${folder}）を指定してください`,
    );
  }
  return normalized;
}
