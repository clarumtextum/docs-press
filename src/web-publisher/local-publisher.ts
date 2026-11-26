// ビルドの出力を、手元のフォルダ（options の web_publisher.local.output_directory）にコピーする公開先。
// 出力したものは `docker_run.sh preview` で配信して確かめる。
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import * as z from 'zod';
import { isExcludedPath } from '../documents/copy-documents.ts';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { logInfo } from '../log/log.ts';
import { nonEmptyString, parseOptions } from '../options/parse-options.ts';
import { APP_DIRECTORY } from '../work-directory/work-directories.ts';
import type { WebPublisher } from './web-publisher.ts';

const LOCATION = 'web_publisher.local';

const localPublisherOptionsSchema = z.strictObject({
  /**
   * 出力先。カレントディレクトリからの相対パス
   */
  output_directory: nonEmptyString(),
});

/**
 * ビルドの出力を、手元のフォルダに出力する公開先を作る。
 *
 * @param options options の web_publisher.local
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @throws DocsPressError options の形が誤っている場合、中身を消してはいけない場所が出力先に指定されている場合
 */
export function createLocalPublisher(
  options: unknown,
  documentsDirectory: string,
): WebPublisher
{
  const { output_directory } = parseOptions(localPublisherOptionsSchema, options ?? {}, LOCATION);
  const outputDirectory = resolve(output_directory);
  // 時間のかかるビルドの前に確かめる。出力先の中身を消す直前（publish）にも、もう一度確かめる
  validateOutputDirectory(outputDirectory, documentsDirectory);
  return {
    // 出力先は preview でルート（/）として配信する
    base: '/',
    /**
     * 出力先の中身を消して、ビルドの出力をコピーする。
     *
     * @param artifactDirectory ビルドの出力のフォルダのパス
     */
    async publish(
      artifactDirectory: string,
    ): Promise<null>
    {
      validateOutputDirectory(outputDirectory, documentsDirectory);
      clearDirectory(outputDirectory);
      cpSync(artifactDirectory, outputDirectory, { recursive: true });
      logInfo(`出力しました: ${relative(process.cwd(), outputDirectory)}`);
      return null;
    },
  };
}

/**
 * 中身を消してよい出力先かを確かめる。次のものは消してはいけないので止める。
 *
 * - カレントディレクトリ（導入先のリポジトリのルート）と、その上の階層
 * - docs-press と、その中・その上の階層。ただし、公開するフォルダが docs-press の中にあるとき（docs-press 自身のリポジトリで実行するとき）は、
 * 次の「公開しない場所」を出力先にできる。公開するフォルダが docs-press そのものなら、.vitepress なども「公開しない場所」に当たるので止める
 * - 公開するフォルダと、その中・その上の階層。ただし、公開するフォルダの中の公開しない場所（名前が「_」か「.」で始まるフォルダの中）は、
 * 出力したものが公開されないので出力先にできる（例：documents/_publish_docs_press）
 *
 * コンテナの中では同じフォルダが別のパスに見える（docs-press は /opt/docs-press/app と /work/docs-press の両方に
 * マウントしている）ので、パスの文字列ではなく、フォルダの実体（デバイスと i ノードの番号）で比べる。
 *
 * @param outputDirectory 出力先のフォルダの絶対パス
 * @param documentsDirectory 公開するフォルダの絶対パス
 */
function validateOutputDirectory(
  outputDirectory: string,
  documentsDirectory: string,
): void
{
  const name = `options の ${LOCATION}.output_directory`;
  if (isSameOrAncestor(outputDirectory, process.cwd())) {
    throw new DocsPressError(`${name} に、カレントディレクトリやその上の階層は指定できません: ${outputDirectory}`);
  }
  const pathInDocuments = pathFromAncestor(documentsDirectory, outputDirectory);
  // 空文字列（公開するフォルダが docs-press そのもの）は「中にある」に含めない
  const isDocumentsInsideApp = Boolean(pathFromAncestor(APP_DIRECTORY, documentsDirectory));
  // 公開するフォルダの中なら、公開しない場所かどうかは次の確認に任せる
  const isInDocumentsInsideApp = isDocumentsInsideApp && pathInDocuments !== null;
  if (overlaps(outputDirectory, APP_DIRECTORY) && !isInDocumentsInsideApp) {
    throw new DocsPressError(`${name} に、docs-press のフォルダと重なる場所（同じ、中、上の階層）は指定できません: ${outputDirectory}`);
  }
  if (isSameOrAncestor(outputDirectory, documentsDirectory) || (pathInDocuments !== null && !isExcludedPath(pathInDocuments))) {
    throw new DocsPressError(
      `${name} に、公開するフォルダと重なる場所（同じ、上の階層、中の公開する場所）は指定できません。公開するフォルダの中に出力するなら、名前が「_」で始まるフォルダにしてください: ${outputDirectory}`,
    );
  }
  if (existsSync(outputDirectory) && !statSync(outputDirectory).isDirectory()) {
    throw new DocsPressError(`${name} がフォルダではありません: ${outputDirectory}`);
  }
}

/**
 * フォルダ自体は消さずに中身だけを消す。preview を起動したまま build し直しても、配信が続くようにするため
 *
 * @param directory 中身を消すフォルダのパス
 */
function clearDirectory(
  directory: string,
): void
{
  mkdirSync(directory, { recursive: true });
  for (const name of readdirSync(directory)) {
    rmSync(join(directory, name), { recursive: true, force: true });
  }
}

/**
 * a と b が同じフォルダか、どちらかがもう一方の上の階層なら true
 *
 * @param a フォルダのパス
 * @param b もう一方のフォルダのパス
 */
function overlaps(
  a: string,
  b: string,
): boolean
{
  return isSameOrAncestor(a, b) || isSameOrAncestor(b, a);
}

/**
 * ancestor が path と同じフォルダか、その上の階層なら true
 *
 * @param ancestor 上の階層かを確かめるフォルダのパス
 * @param path フォルダのパス
 */
function isSameOrAncestor(
  ancestor: string,
  path: string,
): boolean
{
  return pathFromAncestor(ancestor, path) !== null;
}

/**
 * ancestor が path と同じフォルダか、その上の階層なら、ancestor から path への相対パス（同じなら空文字列）。そうでなければ null。
 * path から親へ順にたどり、ancestor と同じ実体のフォルダがあるかで判定する
 *
 * @param ancestor 上の階層かを確かめるフォルダのパス
 * @param path フォルダのパス
 */
function pathFromAncestor(
  ancestor: string,
  path: string,
): string | null
{
  if (!existsSync(ancestor)) {
    return null;
  }
  const ancestorStats = statSync(ancestor);
  const names: string[] = [];
  for (let current = path; ; current = dirname(current)) {
    if (existsSync(current)) {
      const currentStats = statSync(current);
      if (currentStats.dev === ancestorStats.dev && currentStats.ino === ancestorStats.ino) {
        return names.toReversed().join(sep);
      }
    }
    if (dirname(current) === current) {
      return null;
    }
    names.push(basename(current));
  }
}
