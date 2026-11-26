// docs-press の中の作業フォルダの場所。.vitepress/config.ts と前処理の両方から使う。
//
// 公開するフォルダを直接 srcDir にせず作業フォルダにコピーするのは、Vite が既定で、プロジェクト（docs-press）の外の
// ファイルの配信や、そこからの依存パッケージの解決を制限するため（poc-plan.md の §4.1）。
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * docs-press のフォルダ（コンテナの中では /opt/docs-press/app）。resolve で末尾の「/」を取り除く
 */
export const APP_DIRECTORY = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export const WORK_DIRECTORY = join(APP_DIRECTORY, '.work');

/**
 * 公開するフォルダのコピー（VitePress の srcDir）
 */
export const WORK_DOCUMENTS_DIRECTORY = join(WORK_DIRECTORY, 'documents');

/**
 * サイトの設定（公開するフォルダの _settings.yaml）のコピー。公開しないよう、srcDir の外に置く
 */
export const WORK_SITE_SETTINGS_FILE = join(WORK_DIRECTORY, 'settings.yaml');

/**
 * 公開するフォルダの外のファイルへのリンクを書き換えるための設定（source-file-link-settings.ts）。srcDir の外に置く
 */
export const WORK_SOURCE_FILE_LINK_SETTINGS_FILE = join(WORK_DIRECTORY, 'source-file-link.json');

/**
 * VitePress のビルドの出力（VitePress の outDir）。公開先へはここからコピーする
 */
export const WORK_OUTPUT_DIRECTORY = join(WORK_DIRECTORY, 'dist');
