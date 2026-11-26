// D2 の図の描画。D2.js（Go 製の D2 を WASM にしたもの、約 8MB）は、図を含むページを開いたときに初めて読み込む。
import type { D2 } from '@terrastruct/d2';
// D2.js のブラウザ向けの配布ファイルを、加工せずに出力に置き、その URL を受け取る（?url）。
// 通常の import() にすると、Vite が 8MB のファイルを解析・圧縮し直し、ビルドが 40 秒ほど延びるため。
// 別名（d2-browser-script）は .vitepress/config.ts で、パッケージの中のファイルを指すように設定している
import d2ScriptUrl from 'd2-browser-script?url';

/**
 * ダークモードで使う D2 のテーマ（Dark Mauve）。図で dark-theme-id を指定していれば、そちらを使う
 */
const DEFAULT_DARK_THEME_ID = 200;

let d2Promise: Promise<D2> | null = null;
/**
 * D2.js は同時に 1 つしか処理できないので、描画を順番に実行する
 */
let queue: Promise<unknown> = Promise.resolve();
/**
 * SVG の中の id を、ページの中の図どうしで重ならないようにするための番号
 */
let diagramCount = 0;

/**
 * D2 の図を SVG の文字列にする。
 *
 * @param source 図のソース。レイアウトエンジンなどは図の中の vars.d2-config で指定できる
 * @param isDark ダークモードかどうか
 */
export function renderD2(
  source: string,
  isDark: boolean,
): Promise<string>
{
  const task = queue.then(() => compileAndRender(source, isDark));
  queue = task.catch(() => null);
  return task;
}

/**
 * D2 の図のソースをコンパイルし、表示の明暗に合ったテーマの SVG にする。
 *
 * @param source 図のソース
 * @param isDark ダーク表示のときは true
 */
async function compileAndRender(
  source: string,
  isDark: boolean,
): Promise<string>
{
  const d2 = await loadD2();
  try {
    const result = await d2.compile(source);
    // darkThemeID は OS の設定（prefers-color-scheme）で切り替わる SVG になるので、VitePress のダークモードに合わせて themeID を選ぶ
    const { darkThemeID, ...renderOptions } = result.renderOptions;
    diagramCount += 1;
    const svg = await d2.render(result.diagram, {
      ...renderOptions,
      themeID: isDark ? (darkThemeID ?? DEFAULT_DARK_THEME_ID) : renderOptions.themeID,
      // 小さい図が本文の幅まで拡大されないように実寸で出力する（広い図は CSS で縮める）
      scale: 1,
      salt: `d2-diagram-${diagramCount}`,
      noXMLTag: true,
    });
    return rewriteMarkdownLinks(svg);
  } catch (error) {
    throw toReadableError(error);
  }
}

/**
 * 読み込みに失敗したら、次の図でやり直せるようにする。
 * SSR（Server-Side Rendering）のビルドには D2.js を含めない（描画はブラウザだけで行うため）
 */
function loadD2(): Promise<D2> {
  d2Promise ??= (import.meta.env.SSR
    ? Promise.reject(new Error('SSR では描画しません'))
    : import(/* @vite-ignore */ d2ScriptUrl))
    // D2 は Web Worker の中で WASM を動かす。Worker は 1 つを使い回す
    .then((module: unknown) => {
      if (!isD2Module(module)) {
        throw new Error('D2 のクラスがありません');
      }
      return new module.D2();
    })
    .catch((error: unknown) => {
      d2Promise = null;
      throw new Error(`D2.js を読み込めませんでした（${error instanceof Error ? error.message : String(error)}）`);
    });
  return d2Promise;
}

/**
 * 図の中の md への相対リンク（ラベルの Markdown のリンクや link 属性）を、VitePress のページの URL（.html）にする。
 * VitePress が本文のリンクに行う変換は、ブラウザで描画した図には効かないため
 *
 * @param svg 描画した図
 */
function rewriteMarkdownLinks(
  svg: string,
): string
{
  return svg.replace(
    /(href=")([^"#:/][^"#:]*?)\.md(#[^"]*)?"/g,
    (_match, attribute: string, path: string, hash: string | undefined) => `${attribute}${path}.html${hash ?? ''}"`,
  );
}

/**
 * D2 のエラーのメッセージは、エラーの一覧の JSON（[{"range": ..., "errmsg": ...}]）なので、errmsg だけを取り出す
 *
 * @param error D2 が投げたエラー
 */
function toReadableError(
  error: unknown,
): Error
{
  const message = error instanceof Error ? error.message : String(error);
  try {
    const errors: unknown = JSON.parse(message);
    return isD2ErrorList(errors) ? new Error(errors.map((item) => item.errmsg).join('\n')) : new Error(message);
  } catch {
    return new Error(message);
  }
}

/**
 * CDN（Content Delivery Network）から読み込んだモジュールなので、型の定義どおりか（D2 のクラスがあるか）を確かめる
 *
 * @param value 読み込んだモジュール
 */
function isD2Module(
  value: unknown,
): value is typeof import('@terrastruct/d2')
{
  return typeof value === 'object' && value !== null && 'D2' in value && typeof value.D2 === 'function';
}

/**
 * 値が D2 のエラーの一覧（errmsg を持つ項目の配列）かを返す。
 *
 * @param value D2 のエラーのメッセージを JSON として読んだ値
 */
function isD2ErrorList(
  value: unknown,
): value is { errmsg: string }[]
{
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === 'object' && item !== null && 'errmsg' in item && typeof item.errmsg === 'string')
  );
}
