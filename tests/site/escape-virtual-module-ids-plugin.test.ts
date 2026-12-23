import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { createServer, type Plugin } from 'vite';
import { escapeVirtualModuleIdsPlugin, virtualModuleCode } from '../../src/site/escape-virtual-module-ids-plugin.ts';
import { createTemporaryDirectory } from '../helpers/temporary-directory.ts';

/**
 * コードを注入しようとする id の後半（GHSA-p4f5-76q4-ffq7）。テンプレートリテラルと文字列のリテラルを閉じようとする
 */
const INJECTION = 'x`);globalThis.injected=1;("${globalThis.injected=1}\');globalThis.injected=1;//';

describe('escapeVirtualModuleIdsPlugin', () => {
  it('dev にだけ当て、Vite の resolve プラグインより先に load を行う', () => {
    const plugin = escapeVirtualModuleIdsPlugin();
    assert.equal(plugin.apply, 'serve');
    assert.equal(plugin.enforce, 'pre');
  });

  it('Vite の開発サーバーで、__vite-browser-external の id に注入されたコードを実行させない', async (context) => {
    const code = await loadWithViteDevServer(context, `__vite-browser-external:${INJECTION}`, [escapeVirtualModuleIdsPlugin()]);
    const proxy = runModule(code);
    assert.equal(globalThis.injected, undefined);
    assert.throws(() => readProperty(proxy, 'readFile'), (error: Error) => error.message.startsWith(`Module "${INJECTION}" has been externalized`));
  });

  it('プラグインがなければ、Vite 5.4 は id をそのまま埋め込む（このプラグインが要る理由の確認）', async (context) => {
    const code = await loadWithViteDevServer(context, `__vite-browser-external:${INJECTION}`, []);
    assert.ok(code.includes('globalThis.injected=1;("${globalThis.injected=1}'));
  });
});

describe('virtualModuleCode', () => {
  it('__vite-browser-external は、プロパティを読むと Vite と同じ文言のエラーを投げる', () => {
    const proxy = runModule(virtualModuleCode('__vite-browser-external:node:fs') ?? '');
    assert.throws(() => readProperty(proxy, 'readFile'), {
      message: 'Module "node:fs" has been externalized for browser compatibility. Cannot access "node:fs.readFile" in client code.  '
        + 'See https://vite.dev/guide/troubleshooting.html#module-externalized-for-browser-compatibility for more details.',
    });
  });

  it('__vite-optional-peer-dep は、読み込むと Vite と同じ文言のエラーを投げる。注入されたコードは実行しない', () => {
    assert.throws(() => runModule(virtualModuleCode('__vite-optional-peer-dep:sass:vitepress') ?? ''), {
      message: 'Could not resolve "sass" imported by "vitepress". Is it installed?',
    });
    assert.throws(() => runModule(virtualModuleCode(`__vite-optional-peer-dep:${INJECTION}:vitepress`) ?? ''), Error);
    assert.equal(globalThis.injected, undefined);
  });

  it('仮想モジュールでない id は Vite に任せる', () => {
    assert.equal(virtualModuleCode('/index.md'), undefined);
  });
});

declare global {
  var injected: number | undefined;
}

/**
 * Vite の開発サーバーを作り、id のモジュールを load したコードを返す。プラグインの順番も含めて確かめるため、Vite のプラグインをすべて通す
 *
 * @param context テストの context（終わりに開発サーバーを閉じるため）
 * @param id load するモジュールの id
 * @param plugins 加えるプラグイン
 */
async function loadWithViteDevServer(
  context: TestContext,
  id: string,
  plugins: Plugin[],
): Promise<string>
{
  const server = await createServer({
    configFile: false,
    root: createTemporaryDirectory(context),
    plugins,
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  context.after(() => server.close());
  const result = await server.pluginContainer.load(id);
  const code = typeof result === 'string' ? result : result?.code;
  assert.equal(typeof code, 'string');
  return code ?? '';
}

/**
 * 仮想モジュールのコードを実行し、export default の値を返す（モジュールとしてでなく、関数の本体として実行する）
 *
 * @param code 仮想モジュールのコード
 */
function runModule(
  code: string,
): unknown
{
  const run = new Function(code.replace('export default ', 'return '));
  const value: unknown = run();
  return value;
}

/**
 * 値のプロパティを読む（Proxy の get を呼ぶため）
 *
 * @param value プロパティを読む値。オブジェクトでなければ失敗する
 * @param key プロパティの名前
 */
function readProperty(
  value: unknown,
  key: string,
): unknown
{
  if (typeof value !== 'object' || value === null) {
    assert.fail('オブジェクトではありません');
  }
  return Reflect.get(value, key);
}
