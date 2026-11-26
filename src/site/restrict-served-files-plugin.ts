// dev：開発サーバーが配信してよいファイルを、ページの表示に要るフォルダに限る Vite のプラグイン。
//
// VitePress は server.fs.allow に、実行したときのディレクトリから探したワークスペースのルートを加える。
// docker_run.sh dev では、それがコンテナにマウントしたリポジトリのルート（/work）になり、認証情報を含みうる options の JSON や
// .git の中のファイルも /@fs/ の URL で配信できてしまう。開発サーバーは手元からしか接続できないが、この PC で動くほかのプログラムや、
// 今後見つかる Vite の開発サーバーの脆弱性から読まれうるものを減らすため、配信してよいフォルダを狭める。
//
// Vite は設定を合成するときに配列を連結する（mergeConfig）ので、設定や config フックの戻り値の server.fs.allow では狭められない。
// そのため、ほかのプラグイン（VitePress を含む）の config フックの後（enforce: "post"）で、値を置き換える。
// Vite のクライアント（/@vite/client）のフォルダは、Vite が自分で加える。
// build と preview は開発サーバーを使わないので、dev にだけ当てる（apply: "serve"）。
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { APP_DIRECTORY, WORK_DOCUMENTS_DIRECTORY } from '../work-directory/work-directories.ts';

/**
 * 開発サーバーが配信するファイルを、配信してよいフォルダの中に限る Vite のプラグインを作る。
 */
export function restrictServedFilesPlugin(): Plugin {
  return {
    name: 'docs-press:restrict-served-files',
    apply: 'serve',
    enforce: 'post',
    /**
     * Vite の設定の server.fs.allow を、配信してよいフォルダにする。
     *
     * @param config Vite の設定
     */
    config(
      config,
    )
    {
      config.server ??= {};
      config.server.fs ??= {};
      config.server.fs.allow = servedDirectories();
    },
  };
}

/**
 * 開発サーバーが配信してよいフォルダ
 *
 * - 公開するフォルダのコピー（VitePress の srcDir）
 * - テーマと、依存パッケージの事前変換の結果（.vitepress/cache）
 * - テーマがブラウザに読み込む docs-press のコード（src/search/ など）
 * - 依存パッケージ。Node と同じく、docs-press のフォルダから上へたどった node_modules（コンテナでは /opt/docs-press/node_modules にある）
 */
export function servedDirectories(): string[] {
  return [
    WORK_DOCUMENTS_DIRECTORY,
    join(APP_DIRECTORY, '.vitepress'),
    join(APP_DIRECTORY, 'src'),
    ...nodeModulesDirectories(APP_DIRECTORY),
  ];
}

/**
 * directory から上へたどった、各フォルダの node_modules のパスを返す。
 *
 * @param directory 探し始めるフォルダの絶対パス
 * @returns directory とその上のフォルダの node_modules（近い順）
 */
function nodeModulesDirectories(
  directory: string,
): string[]
{
  const parent = dirname(directory);
  const nodeModules = join(directory, 'node_modules');
  return parent === directory ? [nodeModules] : [nodeModules, ...nodeModulesDirectories(parent)];
}
