// options の JSON を標準入力から読む。
import { readFileSync } from 'node:fs';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { type DocsPressOptions, docsPressOptionsSchema } from './docs-press-options.ts';
import { parseOptions } from './parse-options.ts';

/**
 * 標準入力から options の JSON を読み、検証して返す。
 *
 * @throws DocsPressError JSON として読めない場合、options の形が誤っている場合
 */
export function readOptionsFromStandardInput(): DocsPressOptions {
  if (process.stdin.isTTY) {
    throw new DocsPressError('options の JSON を標準入力で渡してください（例：... < docs_press_options.local.json）');
  }
  return parseOptions(docsPressOptionsSchema, parseJson(readFileSync(0, 'utf8')), '');
}

/**
 * JSON.parse のエラーメッセージには入力の一部が含まれることがあるので、理由は出さない
 *
 * @param text options の JSON の文字列
 */
function parseJson(
  text: string,
): unknown
{
  try {
    return JSON.parse(text);
  } catch {
    throw new DocsPressError('options を JSON として読めません（カンマや引用符の過不足がないか確認してください）');
  }
}
