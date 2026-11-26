// サイトの設定（_settings.yaml）を、作業フォルダにコピーする。
// 名前が「_」で始まるので copyDocuments ではコピーされない。公開しないよう、VitePress の srcDir の外に置く。
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SITE_SETTINGS_FILE } from '../site/read-site-settings.ts';

/**
 * 公開するフォルダの直下の _settings.yaml を、workSiteSettingsFile にコピーする。
 * _settings.yaml がなければ、前の設定が残らないよう workSiteSettingsFile を消す。
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param workSiteSettingsFile コピー先の絶対パス
 */
export function copySiteSettings(
  documentsDirectory: string,
  workSiteSettingsFile: string,
): void
{
  const source = join(documentsDirectory, SITE_SETTINGS_FILE);
  if (!existsSync(source)) {
    rmSync(workSiteSettingsFile, { force: true });
    return;
  }
  mkdirSync(dirname(workSiteSettingsFile), { recursive: true });
  copyFileSync(source, workSiteSettingsFile);
}
