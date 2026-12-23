// dev：Vite の仮想モジュール（__vite-browser-external と __vite-optional-peer-dep）を、id をエスケープしたコードで返す Vite のプラグイン。
//
// Vite 5.4 系の開発サーバーは、これらの仮想モジュールのコードに、URL から来た id をエスケープせずに埋め込む（GHSA-p4f5-76q4-ffq7）。
// /@id/__vite-browser-external:<任意の文字列> の URL でコードを注入でき、server.fs の制限を越えてファイルを読まれたり、
// サーバーの上でコードを実行されたりする。修正版は Vite 6.4.6 以上で、vitepress 1.6.4 が依存する 5.4 系には修正版がない。
//
// そこで、Vite の resolve プラグイン（vite:resolve）より先に load を行い（enforce: "pre"）、同じ働きのコードを、id を
// JSON.stringify で文字列のリテラルにして返す。中身は Vite 5.4.21 の vite:resolve の load と同じ（エラーの文言も同じ）。
// build では Vite が `export default {}` を返すだけで id を埋め込まないので、dev にだけ当てる（apply: "serve"）。
import type { Plugin } from 'vite';

/**
 * ブラウザでは使えない Node の組み込みモジュールなどを、読み込んだときの代わりの仮想モジュール
 */
const BROWSER_EXTERNAL_ID = '__vite-browser-external';
/**
 * 入っていない任意の依存パッケージ（optional の peer dependency）の代わりの仮想モジュール
 */
const OPTIONAL_PEER_DEP_ID = '__vite-optional-peer-dep';

/**
 * Vite の仮想モジュールを、id をエスケープしたコードで返す Vite のプラグインを作る。
 */
export function escapeVirtualModuleIdsPlugin(): Plugin {
  return {
    name: 'docs-press:escape-virtual-module-ids',
    apply: 'serve',
    enforce: 'pre',
    /**
     * 仮想モジュールのコードを返す。ほかの id は Vite に任せる（undefined を返す）。
     *
     * @param id モジュールの id
     */
    load(
      id,
    )
    {
      return virtualModuleCode(id);
    },
  };
}

/**
 * 仮想モジュールのコードを作る。id は文字列のリテラルとしてだけ埋め込む。
 *
 * @param id モジュールの id
 * @returns 仮想モジュールのコード。仮想モジュールの id でなければ undefined
 */
export function virtualModuleCode(
  id: string,
): string | undefined
{
  if (id.startsWith(BROWSER_EXTERNAL_ID)) {
    const moduleId = id.slice(BROWSER_EXTERNAL_ID.length + 1);
    return `const moduleId = ${JSON.stringify(moduleId)};
export default new Proxy({}, {
  get(_, key) {
    throw new Error('Module "' + moduleId + '" has been externalized for browser compatibility. Cannot access "' + moduleId + '.' + String(key) + '" in client code.  See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.');
  }
});`;
  }
  if (id.startsWith(OPTIONAL_PEER_DEP_ID)) {
    const [, peerDep = '', parentDep = ''] = id.split(':');
    return `throw new Error(${JSON.stringify(`Could not resolve "${peerDep}" imported by "${parentDep}". Is it installed?`)});`;
  }
  return undefined;
}
