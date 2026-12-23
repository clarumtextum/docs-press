// 公開するフォルダの中身を、作業フォルダ（VitePress の srcDir）にコピーする。
//
// シンボリックリンクは、リポジトリ（カレントディレクトリ）の中を指すものだけをたどり、リンク先の中身をコピーする。
// リポジトリの外を指すもの、リンク先がないもの、自分自身や上の階層のフォルダを指すもの（たどると終わらない）は、警告を出してコピーしない。
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { logWarning } from '../log/log.ts';
import { normalizeFrontMatter } from './normalize-front-matter.ts';

/**
 * 名前がこれらで始まるファイルとフォルダはコピーしない（_draft.md、_wip/、.git など）
 */
const EXCLUDED_PREFIXES = [
  '_',
  '.',
];
const MARKDOWN_SUFFIX = '.md';

/**
 * 作業フォルダを空にしてから、公開するフォルダの中身をコピーする。
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param workDocumentsDirectory コピー先（作業フォルダの、公開するフォルダのコピー）の絶対パス
 */
export function copyDocuments(
  documentsDirectory: string,
  workDocumentsDirectory: string,
): void
{
  rmSync(workDocumentsDirectory, { recursive: true, force: true });
  mkdirSync(workDocumentsDirectory, { recursive: true });
  for (const name of readdirSync(documentsDirectory).filter((name) => !isExcludedName(name))) {
    copyEntry(documentsDirectory, workDocumentsDirectory, name);
  }
}

/**
 * 公開するフォルダの中の 1 つのパスの変更を、作業フォルダに反映する（dev で、変更されたファイルだけを反映するため）。
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param workDocumentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 * @param relativePath 公開するフォルダからの相対パス
 */
export function syncDocumentPath(
  documentsDirectory: string,
  workDocumentsDirectory: string,
  relativePath: string,
): void
{
  const target = join(workDocumentsDirectory, relativePath);
  if (isExcludedPath(relativePath) || !existsSync(join(documentsDirectory, relativePath))) {
    rmSync(target, { recursive: true, force: true });
    return;
  }
  mkdirSync(dirname(target), { recursive: true });
  copyEntry(documentsDirectory, workDocumentsDirectory, relativePath);
}

/**
 * 公開しないパスかどうか。途中のフォルダのどれかの名前が「_」か「.」で始まっていれば公開しない。
 *
 * @param relativePath 公開するフォルダからの相対パス
 */
export function isExcludedPath(
  relativePath: string,
): boolean
{
  return relativePath.split(sep).some((name) => isExcludedName(name));
}

/**
 * 公開するフォルダの中の 1 つのファイルかフォルダを、作業フォルダにコピーする。公開しない名前のものと、たどってはいけないシンボリックリンクは除く。
 *
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @param workDocumentsDirectory 作業フォルダの、公開するフォルダのコピーの絶対パス
 * @param relativePath 公開するフォルダからの相対パス
 */
function copyEntry(
  documentsDirectory: string,
  workDocumentsDirectory: string,
  relativePath: string,
): void
{
  const source = join(documentsDirectory, relativePath);
  const target = join(workDocumentsDirectory, relativePath);
  cpSync(source, target, {
    recursive: true,
    // シンボリックリンクは、リンクではなくリンク先の中身をコピーする（作業フォルダからは、元の相対パスのリンク先が見えないため）
    dereference: true,
    filter: (path) => (path === source || !isExcludedName(basename(path))) && isFollowableLink(path),
  });
  // source 自体が、たどらないシンボリックリンクだった場合
  if (!existsSync(target)) {
    return;
  }
  for (const markdownPath of listMarkdownFiles(target)) {
    const displayPath = relative(process.cwd(), join(documentsDirectory, relative(workDocumentsDirectory, markdownPath)));
    normalizeFrontMatter(markdownPath, displayPath);
  }
}

/**
 * path がシンボリックリンクでなければ true。シンボリックリンクなら、たどってよいものだけ true
 *
 * @param path 確かめるパス
 */
function isFollowableLink(
  path: string,
): boolean
{
  if (!lstatSync(path).isSymbolicLink()) {
    return true;
  }
  const result = checkLink(path);
  if ('reason' in result) {
    logWarning(`${result.reason}: ${relative(process.cwd(), path)}`);
    return false;
  }
  return true;
}

/**
 * シンボリックリンクがたどってよいものなら、リンク先の実体のパスを返す。たどらないものなら null を返す（警告は出さない）。
 * たどってよいかの決まりは、copyDocuments がコピーするかどうかと同じ。
 *
 * @param path シンボリックリンクのパス
 */
export function followableLinkTarget(
  path: string,
): string | null
{
  const result = checkLink(path);
  return 'target' in result ? result.target : null;
}

/**
 * シンボリックリンクをたどってよいかを確かめる。
 *
 * @param path シンボリックリンクのパス
 * @returns たどってよいならリンク先の実体のパス、たどらないなら公開しない理由
 */
function checkLink(
  path: string,
): { target: string } | { reason: string }
{
  let linkTarget: string;
  try {
    linkTarget = realpathSync(path);
  } catch {
    return { reason: 'シンボリックリンクのリンク先がないので、公開しません' };
  }
  if (!isSameOrInside(linkTarget, realpathSync(process.cwd()))) {
    return { reason: 'リポジトリの外を指すシンボリックリンクは、公開しません' };
  }
  if (statSync(linkTarget).isDirectory() && isSameOrInside(realpathSync(dirname(path)), linkTarget)) {
    return { reason: '自分自身か上の階層のフォルダを指すシンボリックリンクは、公開しません' };
  }
  return { target: linkTarget };
}

/**
 * path が directory そのものか、その中にあるか。どちらも絶対パス
 *
 * @param path 確かめるパス
 * @param directory フォルダのパス
 */
export function isSameOrInside(
  path: string,
  directory: string,
): boolean
{
  const relativePath = relative(directory, path);
  return relativePath === '' || (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
}

/**
 * 公開しない名前（「_」か「.」で始まる）かを確かめる。
 *
 * @param name ファイルかフォルダの名前
 */
function isExcludedName(
  name: string,
): boolean
{
  return EXCLUDED_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * path がファイルならそれ自体、フォルダなら中の md を返す。
 *
 * @param path ファイルかフォルダのパス
 * @returns md のファイルのパス（path の後ろに続けたもの。path が絶対パスなら絶対パス）
 */
function listMarkdownFiles(
  path: string,
): string[]
{
  if (!statSync(path).isDirectory()) {
    return path.endsWith(MARKDOWN_SUFFIX) ? [path] : [];
  }
  return readdirSync(path, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith(MARKDOWN_SUFFIX))
    .map((name) => join(path, name))
    .filter((filePath) => statSync(filePath).isFile());
}
