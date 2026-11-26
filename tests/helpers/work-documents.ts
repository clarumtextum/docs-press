// サイドバーなどのテストで使う、作業フォルダの、公開するフォルダのコピー。
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { copyDocuments } from '../../src/documents/copy-documents.ts';
import { APP_DIRECTORY } from '../../src/work-directory/work-directories.ts';
import { captureLogs } from './capture-logs.ts';
import { createTemporaryDirectory, writeFiles } from './temporary-directory.ts';

/**
 * md を一時フォルダに書き、build と同じ前処理（copyDocuments）で作業フォルダの代わりの一時フォルダにコピーする。
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param files 公開するフォルダからの相対パスと、ファイルの中身
 * @returns コピー先の絶対パス
 */
export function createWorkDocuments(
  context: TestContext,
  files: Record<string, string>,
): string
{
  const documents = createTemporaryDirectory(context);
  writeFiles(documents, files);
  return copyToWorkDocuments(context, documents);
}

/**
 * docs-press の中のサンプル（samples/sidebar など）を、作業フォルダの代わりの一時フォルダにコピーする。
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param samplePath docs-press のフォルダからの相対パス
 */
export function createWorkDocumentsFromSample(
  context: TestContext,
  samplePath: string,
): string
{
  return copyToWorkDocuments(context, join(APP_DIRECTORY, samplePath));
}

/**
 * 前処理の警告（壊れた front matter など）は、copy-documents.test.ts で確かめるので、ここでは表示しない
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param documents コピーする公開するフォルダの絶対パス
 */
function copyToWorkDocuments(
  context: TestContext,
  documents: string,
): string
{
  const workDocuments = join(createTemporaryDirectory(context), 'documents');
  captureLogs(context);
  copyDocuments(documents, workDocuments);
  return workDocuments;
}
