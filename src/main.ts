// docs-press のコマンドの入り口。docker_run.sh から、導入先のリポジトリのルートをカレントディレクトリにして呼ばれる。
//
//   node src/main.ts build [--publish_base_path <path>]      標準入力の options でビルドし、公開先に出力する
//   node src/main.ts dev --port <port>                       標準入力の options で開発サーバーを起動する
//   node src/main.ts preview --directory <dir> --port <port> [--publish_base_path <path>]
//                                                            出力したフォルダを配信する
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { runBuildCommand } from './commands/build-command.ts';
import { runDevCommand } from './commands/dev-command.ts';
import { runPreviewCommand } from './commands/preview-command.ts';
import { DocsPressError } from './errors/docs-press-error.ts';
import { parsePublishBasePathArgument } from './options/parse-publish-base-path-argument.ts';

const ARGUMENT_OPTIONS = {
  port: { type: 'string' },
  directory: { type: 'string' },
  publish_base_path: { type: 'string' },
} satisfies ParseArgsConfig['options'];

await main();

/**
 * コマンドを実行する。DocsPressError ならメッセージだけを出して、終了コードを 1 にする。
 */
async function main(): Promise<void> {
  try {
    await runCommand(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof DocsPressError)) {
      throw error;
    }
    console.error(`エラー: ${error.message}`);
    process.exitCode = 1;
  }
}

/**
 * コマンドの引数を読み、指定されたコマンド（build・dev・preview）を実行する。
 *
 * @param argumentList コマンドの引数（node とスクリプトのパスは除く）
 */
async function runCommand(
  argumentList: string[],
): Promise<void>
{
  const { positionals, values } = parseArgumentList(argumentList);
  // parseArgs は、指定のない引数とオプションを undefined にするので、ここで null にそろえる
  const command = positionals[0] ?? null;
  const unexpectedArgument = positionals[1] ?? null;
  const port = values.port ?? null;
  const publishBasePath = parsePublishBasePathArgument(values.publish_base_path ?? null);
  if (unexpectedArgument !== null) {
    throw new DocsPressError(`余分な引数があります: ${unexpectedArgument}`);
  }
  switch (command) {
    case 'build':
      return runBuildCommand(publishBasePath);
    case 'dev':
      return runDevCommand(parsePort(port));
    case 'preview':
      return runPreviewCommand(values.directory ?? '', parsePort(port), publishBasePath ?? '/');
    default:
      throw new DocsPressError(`不明なコマンドです: ${command ?? '（なし）'}`);
  }
}

/**
 * コマンドの引数を、位置の引数とオプションに分ける。
 *
 * @param argumentList コマンドの引数（node とスクリプトのパスは除く）
 * @throws DocsPressError 知らないオプションや、値のないオプションがある場合
 */
function parseArgumentList(
  argumentList: string[],
)
{
  try {
    return parseArgs({ args: argumentList, allowPositionals: true, options: ARGUMENT_OPTIONS });
  } catch (error) {
    throw new DocsPressError(`引数が誤っています: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * コマンドの引数のポート番号を数値にする。
 *
 * @param value コマンドの引数のポート番号。指定がなければ null
 * @throws DocsPressError 1〜65535 の整数でない場合
 */
function parsePort(
  value: string | null,
): number
{
  const port = value === null ? Number.NaN : Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DocsPressError(`ポートは 1〜65535 の数字で指定してください: ${value ?? '（なし）'}`);
  }
  return port;
}
