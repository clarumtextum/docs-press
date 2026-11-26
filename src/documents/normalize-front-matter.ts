// 作業フォルダにコピーした md の front matter を、VitePress と vitepress-sidebar がそのまま扱える形に直す。
// 元の md は変えない。
import { readFileSync, writeFileSync } from 'node:fs';
import matter from 'gray-matter';
import { orderValue, parseFrontMatterData, titleValue } from '../front-matter/front-matter-values.ts';
import { logWarning } from '../log/log.ts';

/**
 * 先頭の front matter（「---」の行から、次の「---」または「...」の行まで）
 */
const FRONT_MATTER_PATTERN = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
const BYTE_ORDER_MARK = '﻿';

/**
 * 作業フォルダの md の front matter を直す。
 *
 * - YAML として壊れている、またはキーと値の形式でない場合は、警告を出して front matter を取り除く。
 * VitePress は壊れた front matter でビルドが失敗するため（警告にとどめ、ビルドは止めない）。
 * - title が文字列以外（`title: 2026` など）の場合は、文字列にして書き直す。vitepress-sidebar が文字列以外の title で失敗するため。
 * - order が数値でない場合は、警告だけ出す（サイドバーの並び替えで無視する）。
 *
 * @param filePath 作業フォルダの md の絶対パス
 * @param displayPath 警告に表示するパス（元の md の、カレントディレクトリからの相対パス）
 */
export function normalizeFrontMatter(
  filePath: string,
  displayPath: string,
): void
{
  const original = readFileSync(filePath, 'utf8');
  const text = original.startsWith(BYTE_ORDER_MARK) ? original.slice(BYTE_ORDER_MARK.length) : original;
  if (!matter.test(text)) {
    return;
  }
  const data = parseFrontMatterData(text);
  if (data === null) {
    logWarning(`${displayPath}: front matter を YAML のキーと値として読めないため、front matter なしとして扱います`);
    writeFileSync(filePath, removeFrontMatter(text));
    return;
  }
  if (data['order'] !== undefined && orderValue(data['order']) === null) {
    logWarning(`${displayPath}: order が数値ではないため無視します`);
  }
  const title = titleValue(data['title']);
  if (data['title'] !== undefined && typeof data['title'] !== 'string' && title !== null) {
    writeFileSync(filePath, matter.stringify(matter(text).content, { ...data, title }));
  }
}

/**
 * 閉じる行が見つからない場合は、先頭に空行を足して front matter として読まれないようにする（本文として表示される）
 *
 * @param text md の本文
 */
function removeFrontMatter(
  text: string,
): string
{
  return FRONT_MATTER_PATTERN.test(text) ? text.replace(FRONT_MATTER_PATTERN, '') : `\n${text}`;
}
