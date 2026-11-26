// options の documents_directory を絶対パスにし、公開できるフォルダかを確かめる。
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { DocsPressError } from '../errors/docs-press-error.ts';

/**
 * options の documents_directory を絶対パスにし、フォルダがあるかを確かめる。
 *
 * @param documentsDirectory カレントディレクトリ（導入先のリポジトリのルート）からの相対パス
 * @throws DocsPressError フォルダがない場合
 */
export function resolveDocumentsDirectory(
  documentsDirectory: string,
): string
{
  const absolutePath = resolve(documentsDirectory);
  if (!existsSync(absolutePath) || !statSync(absolutePath).isDirectory()) {
    throw new DocsPressError(`options の documents_directory のフォルダがありません: ${documentsDirectory}`);
  }
  return absolutePath;
}
