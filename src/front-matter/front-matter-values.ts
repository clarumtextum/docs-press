// front matter の title と order を、サイドバーとサイトのタイトルに使える値にする。
// 規則は README の「front matter」を参照。
import { readFileSync } from 'node:fs';
import matter from 'gray-matter';

export type FrontMatterValues = {
  title: string | null;
  order: number | null;
};

/**
 * md ファイルの front matter から title と order を読む。
 * front matter がない・壊れている・キーと値の形式でない場合は、どちらも null にする（警告は前処理で出す）。
 *
 * @param filePath md ファイルのパス
 */
export function readFrontMatterValues(
  filePath: string,
): FrontMatterValues
{
  const data = parseFrontMatterData(readFileSync(filePath, 'utf8'));
  if (data === null) {
    return { title: null, order: null };
  }
  return { title: titleValue(data['title']), order: orderValue(data['order']) };
}

/**
 * md の本文から front matter を読む。
 *
 * @param text md の本文
 * @returns キーと値の形式の front matter。front matter がなければ空のオブジェクト。壊れている・キーと値の形式でなければ null
 */
export function parseFrontMatterData(
  text: string,
): Record<string, unknown> | null
{
  let data: unknown;
  try {
    // VitePress と vitepress-sidebar も gray-matter で読むので、壊れているかどうかの判定がそろう
    data = matter(text).data;
  } catch {
    return null;
  }
  return isRecord(data) ? data : null;
}

/**
 * title の値を表示名にする。`title: 2026` のように文字列以外として読まれた値も文字列にする。
 *
 * @param value front matter の title の値
 * @returns 表示名。指定がない、または空なら null
 */
export function titleValue(
  value: unknown,
): string | null
{
  // value は front matter のオブジェクトから取り出した値なので、キーがなければ undefined
  if (value === undefined || value === null) {
    return null;
  }
  // YAML の日付（title: 2026-01-01）は Date として読まれるので、書いたとおりの形に戻す
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  return text.trim() === '' ? null : text;
}

/**
 * order の値を並び替えに使う数値にする。
 *
 * @param value front matter の order の値
 * @returns order の値。指定がない、または数値でない（文字列、true など）場合は null
 */
export function orderValue(
  value: unknown,
): number | null
{
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * キーと値の形式（配列でないオブジェクト）かどうか
 *
 * @param value 確かめる値
 */
function isRecord(
  value: unknown,
): value is Record<string, unknown>
{
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
