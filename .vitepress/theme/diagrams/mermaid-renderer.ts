// Mermaid の図の描画。Mermaid は大きいので、図を含むページを開いたときに初めて読み込む。
import type { Mermaid } from 'mermaid';
// Mermaid の 1 ファイルにまとめた配布ファイル（読み込むと globalThis.mermaid になる）を、加工せずに出力に置き、その URL を受け取る（?url）。
// import("mermaid") にすると、Vite が Mermaid と依存パッケージを解析・圧縮し直し、ビルドが 40 秒ほど延びるため
import mermaidScriptUrl from 'mermaid/dist/mermaid.min.js?url';

let mermaidPromise: Promise<Mermaid> | null = null;
/**
 * mermaid.render に渡す id を、ページの中で重ならないようにするための番号
 */
let diagramCount = 0;

/**
 * Mermaid の図を SVG の文字列にする。
 *
 * @param source 図のソース
 * @param isDark ダークモードかどうか
 */
export async function renderMermaid(
  source: string,
  isDark: boolean,
): Promise<string>
{
  const mermaid = await loadMermaid();
  // テーマは図ごとに変わりうるので、描画のたびに設定する。
  // suppressErrorRendering は、構文エラーのときに Mermaid が自分でエラーの図（爆弾の絵）を出さず、例外にするため
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: isDark ? 'dark' : 'default',
  });
  diagramCount += 1;
  const { svg } = await mermaid.render(`mermaid-diagram-${diagramCount}`, source);
  return svg;
}

/**
 * 読み込みに失敗したら、次の図でやり直せるようにする
 */
function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= loadScript(mermaidScriptUrl)
    .then(() => {
      // mermaid.min.js は、読み込むとグローバル変数 mermaid を作る
      const loaded: unknown = Reflect.get(globalThis, 'mermaid');
      if (!isMermaid(loaded)) {
        throw new Error('グローバル変数 mermaid がありません');
      }
      return loaded;
    })
    .catch((error: unknown) => {
      mermaidPromise = null;
      throw new Error(`Mermaid を読み込めませんでした（${error instanceof Error ? error.message : String(error)}）`);
    });
  return mermaidPromise;
}

/**
 * スクリプトの要素を head に足して読み込み、読み終わるのを待つ。
 *
 * @param url 読み込むスクリプトの URL
 */
function loadScript(
  url: string,
): Promise<void>
{
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(url));
    };
    document.head.appendChild(script);
  });
}

/**
 * CDN から読み込んだスクリプトが作った値なので、使う関数があるかを確かめる
 *
 * @param value スクリプトが作った値（window.mermaid）
 */
function isMermaid(
  value: unknown,
): value is Mermaid
{
  return (
    typeof value === 'object' &&
    value !== null &&
    'initialize' in value &&
    typeof value.initialize === 'function' &&
    'render' in value &&
    typeof value.render === 'function'
  );
}
