// VitePress の設定。公開するフォルダは、前処理（src/documents/copy-documents.ts）で作業フォルダにコピーしてから読む。
// 作業フォルダから読む値は、設定を読むたびに作り直す（dev では、それらが変わったときに設定を読み直す。src/commands/dev-command.ts の siteStructure）。
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitepress';
import { ATTRS_OPTIONS } from '../src/markdown/attrs-options.ts';
import { diagramFencePlugin } from '../src/markdown/diagram-fence-plugin.ts';
import { escapeVueTemplatePlugin } from '../src/markdown/escape-vue-template-plugin.ts';
import { sourceFileLinkPlugin } from '../src/markdown/source-file-link-plugin.ts';
import { readSourceFileLinkSettings } from '../src/markdown/source-file-link-settings.ts';
import { LOCAL_SEARCH_OPTIONS } from '../src/search/local-search-options.ts';
import { buildNavigation } from '../src/site/build-navigation.ts';
import { readSiteSettings } from '../src/site/read-site-settings.ts';
import { readSiteTitle } from '../src/site/read-site-title.ts';
import { escapeVirtualModuleIdsPlugin } from '../src/site/escape-virtual-module-ids-plugin.ts';
import { restrictServedFilesPlugin } from '../src/site/restrict-served-files-plugin.ts';
import {
  WORK_DOCUMENTS_DIRECTORY,
  WORK_OUTPUT_DIRECTORY,
  WORK_SITE_SETTINGS_FILE,
  WORK_SOURCE_FILE_LINK_SETTINGS_FILE,
} from '../src/work-directory/work-directories.ts';

/**
 * サイトの設定の誤りは、build と dev が VitePress を動かす前に確かめている
 */
const siteSettings = readSiteSettings(WORK_SITE_SETTINGS_FILE);
const navigation = buildNavigation(WORK_DOCUMENTS_DIRECTORY, siteSettings.navigation.items);
const sourceFileLinkSettings = readSourceFileLinkSettings(WORK_SOURCE_FILE_LINK_SETTINGS_FILE);

export default defineConfig({
  title: readSiteTitle(WORK_DOCUMENTS_DIRECTORY),
  lang: 'ja',
  srcDir: WORK_DOCUMENTS_DIRECTORY,
  outDir: WORK_OUTPUT_DIRECTORY,
  markdown: {
    // 行の末尾の {...} を HTML の属性として読ませず、書いたとおりの文字として出す
    attrs: ATTRS_OPTIONS,
    config: (markdown) => {
      // ```mermaid と ```d2 を、ブラウザで図を描画するコンポーネント（.vitepress/theme/）に置き換える
      markdown.use(diagramFencePlugin);
      // 地の文やインラインコードの {{ }} と、タグに見える文字列を、Vue のテンプレートとして解釈させず、書いたとおりの文字として出す
      markdown.use(escapeVueTemplatePlugin);
      // 公開するフォルダの外のファイル（ソースコードなど）へのリンクを、Bitbucket や GitHub でそのファイルを表示する URL にする
      markdown.use(sourceFileLinkPlugin, sourceFileLinkSettings);
    },
  },
  vite: {
    // dev で、開発サーバーが配信するファイルを、ページの表示に要るフォルダに限る（リポジトリの options の JSON や .git を配信しない）。
    // また、Vite 5.4 の仮想モジュールが URL から来た id をエスケープせずに埋め込む脆弱性（GHSA-p4f5-76q4-ffq7）を塞ぐ
    plugins: [restrictServedFilesPlugin(), escapeVirtualModuleIdsPlugin()],
    resolve: {
      // D2.js のブラウザ向けの配布ファイル（.vitepress/theme/diagrams/d2-renderer.ts が ?url で読む）。
      // パッケージの exports はこのファイルを公開していないので、パッケージの場所から組み立てる
      // 名前だけの別名は「?url」の付いた import に当たらないので、正規表現で指定する
      alias: [{ find: /^d2-browser-script(?=\?|$)/, replacement: d2BrowserScriptPath() }],
    },
    // ?url で読み込む Mermaid と D2.js の配布ファイルは、dev での依存パッケージの事前変換（optimizeDeps）の対象から外す。
    // 対象にすると、変換の結果のファイルが見つからないというエラーで、ページを表示できない
    // 名前は import に書いた文字列（?url を含む）と完全に一致させる必要がある
    optimizeDeps: { exclude: ['d2-browser-script?url', 'mermaid/dist/mermaid.min.js?url'] },
  },
  themeConfig: {
    nav: navigation.nav,
    sidebar: navigation.sidebar,
    // 目次には h1 から出す（VitePress の既定は h2 だけ）。ページの front matter の outline があれば、そちらを優先する
    outline: { level: [1, siteSettings.outline.deepest_heading_level] },
    search: { provider: 'local', options: LOCAL_SEARCH_OPTIONS },
  },
});

/**
 * `@terrastruct/d2` の Node 向けの入り口（dist/node-esm/index.js）から、ブラウザ向けの dist/browser/index.js を指す
 */
function d2BrowserScriptPath(): string {
  return join(dirname(fileURLToPath(import.meta.resolve('@terrastruct/d2'))), '..', 'browser', 'index.js');
}
