// テストで使う一時フォルダ。テストが終わると消す。
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

/**
 * 一時フォルダを作り、テストの終わりに消す。
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @returns 一時フォルダの実体のパス（/tmp がシンボリックリンクの環境でも、process.cwd() と比べられるようにするため）
 */
export function createTemporaryDirectory(
  context: TestContext,
): string
{
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'docs-press-test-')));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/**
 * カレントディレクトリを directory に変え、テストの終わりに元に戻す。
 * テストのファイルは別々のプロセスで実行されるので、ほかのファイルのテストには影響しない。
 *
 * @param context テストの context（終わりにカレントディレクトリを元に戻すため）
 * @param directory 移るフォルダのパス
 */
export function changeDirectory(
  context: TestContext,
  directory: string,
): void
{
  const original = process.cwd();
  process.chdir(directory);
  context.after(() => process.chdir(original));
}

/**
 * ファイルを書く。途中のフォルダも作る。
 *
 * @param directory ファイルを書くフォルダのパス
 * @param files directory からの相対パスと、ファイルの中身
 */
export function writeFiles(
  directory: string,
  files: Record<string, string>,
): void
{
  for (const [relativePath, content] of Object.entries(files)) {
    const path = join(directory, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}
