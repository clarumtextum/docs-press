// サイトのタイトルを決める。公開するフォルダの直下の index.md の title、なければ「Documents」。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readFrontMatterValues } from '../front-matter/front-matter-values.ts';

const DEFAULT_SITE_TITLE = 'Documents';

/**
 * サイトの名前を返す。トップページ（index.md）の title、なければ既定の名前。
 *
 * @param documentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 */
export function readSiteTitle(
  documentsDirectory: string,
): string
{
  const indexPath = join(documentsDirectory, 'index.md');
  if (!existsSync(indexPath)) {
    return DEFAULT_SITE_TITLE;
  }
  return readFrontMatterValues(indexPath).title ?? DEFAULT_SITE_TITLE;
}
