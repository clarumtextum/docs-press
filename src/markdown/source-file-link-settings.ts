// 公開するフォルダの外のファイルへのリンクを書き換えるため（source-file-link-plugin.ts）の設定。
// build と dev が作業フォルダに書き、VitePress の設定（.vitepress/config.ts）が読んでプラグインに渡す。
// VitePress の設定は build と dev とは別に読み込まれるので、options から作った値を、ファイルを通して渡す。
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as z from 'zod';
import type { GitService } from '../git-service/git-service.ts';
import { nonEmptyString, optionalValue, parseOptions } from '../options/parse-options.ts';

const sourceFileLinkSettingsSchema = z.strictObject({
  /**
   * リポジトリのルート（カレントディレクトリ）の絶対パス。リンク先がリポジトリの中にあるかを確かめ、URL のパスを作るのに使う
   */
  repository_directory: nonEmptyString(),
  /**
   * 公開するフォルダの絶対パス
   */
  documents_directory: nonEmptyString(),
  /**
   * リポジトリのファイルを表示する URL の、パスより前の部分（GitService の sourceFileBaseUrl）。
   * options に git_service がなければ null（URL を作れないので、リンクにしない）
   */
  source_file_base_url: optionalValue(nonEmptyString()),
});

export type SourceFileLinkSettings = z.infer<typeof sourceFileLinkSettingsSchema>;

/**
 * 設定を作って settingsFile に書く。
 *
 * @param settingsFile 設定を書くファイルのパス
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param gitService options の git_service から作ったもの。なければ null
 */
export function writeSourceFileLinkSettings(
  settingsFile: string,
  documentsDirectory: string,
  gitService: GitService | null,
): void
{
  // シンボリックリンクを含むパスでも比べられるよう、実体のパスにする
  const settings: SourceFileLinkSettings = {
    repository_directory: realpathSync(process.cwd()),
    documents_directory: realpathSync(documentsDirectory),
    source_file_base_url: gitService?.sourceFileBaseUrl ?? null,
  };
  mkdirSync(dirname(settingsFile), { recursive: true });
  writeFileSync(settingsFile, JSON.stringify(settings));
}

/**
 * writeSourceFileLinkSettings が書いた設定を読む。
 *
 * @param settingsFile 設定を書いたファイルのパス
 * @throws DocsPressError ファイルの形が違う場合（build と dev が書いたものなので、ふつうは起きない）
 */
export function readSourceFileLinkSettings(
  settingsFile: string,
): SourceFileLinkSettings
{
  return parseOptions(sourceFileLinkSettingsSchema, JSON.parse(readFileSync(settingsFile, 'utf8')), '', settingsFile);
}
