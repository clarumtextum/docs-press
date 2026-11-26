// markdown-it のプラグイン。VitePress は md から作った HTML を Vue のテンプレートとして扱うので、地の文やインラインコードの
// `{{ }}` が式として評価され（`{{ orderId }}` は消え、`{{ 1 + 1 }}` は 2 になる）、`<OrderId>` のようなタグに見える文字列で
// ビルドが失敗する。書き手が v-pre などを意識しなくてよいよう、これらを書いたとおりの文字として出す（poc-plan.md の §4.6）。
//
// - テキストとインラインコードの「{」は文字参照（&#123;）にする。Vue は文字参照を補間の始まりとみなさず、ブラウザは「{」と表示する
// - HTML のタグとして知られていない名前のタグ（<OrderId>、<order> など）は、「<」を &lt; にして文字として出す
// - HTML のタグ（<br>、<details> など）とコメントは、HTML のまま出す
//
// コードブロックは VitePress が既定で v-pre を付けるので、ここでは扱わない。md の中で Vue のコンポーネントを使うことはできなくなる。
import htmlTags from 'html-tags';
import type { MarkdownRenderer } from 'vitepress';

/**
 * HTML のタグの名前。Vue は大文字を含む名前（<Details> など）をコンポーネントとして扱うので、小文字のものだけを HTML とみなす
 */
const HTML_TAG_NAMES = new Set<string>(htmlTags);

/**
 * タグの先頭（「<」か「</」とタグの名前）。コメント（<!-- -->）や宣言（<!DOCTYPE>）には当たらない
 */
const TAG_PATTERN = /<\/?([A-Za-z][A-Za-z0-9-]*)[^>]*>?/g;

/**
 * VitePress が、ページの <script> と <style> として取り出すブロックの先頭。中身は JavaScript と CSS なので変えない
 */
const PAGE_BLOCK_PREFIXES = [
  '<script',
  '<style',
];

/**
 * VitePress の markdown.config から使う。
 *
 * @param markdown VitePress の markdown-it
 */
export function escapeVueTemplatePlugin(
  markdown: MarkdownRenderer,
): void
{
  const rules = markdown.renderer.rules;
  const defaultText = rules.text;
  const defaultCodeInline = rules.code_inline;
  const escapeHtml = markdown.utils.escapeHtml;

  rules.text = (tokens, index, options, environment, renderer) =>
    escapeBraces(defaultText?.(tokens, index, options, environment, renderer) ?? escapeHtml(tokens[index]?.content ?? ''));
  rules.code_inline = (tokens, index, options, environment, renderer) =>
    escapeBraces(defaultCodeInline?.(tokens, index, options, environment, renderer) ?? '');
  rules.html_inline = (tokens, index) => escapeUnknownTags(tokens[index]?.content ?? '', escapeHtml);
  rules.html_block = (tokens, index) => renderHtmlBlock(tokens[index]?.content ?? '', escapeHtml);
}

/**
 * HTML のブロック（行の先頭がタグで始まるまとまり）を出す。
 * 先頭のタグが HTML のタグでない場合（<OrderId> だけの行など）は、段落の文字として出す。
 *
 * @param content HTML のブロックの内容
 * @param escapeHtml HTML の特別な文字を文字参照にする関数
 */
function renderHtmlBlock(
  content: string,
  escapeHtml: (text: string) => string,
): string
{
  if (PAGE_BLOCK_PREFIXES.some((prefix) => content.trimStart().startsWith(prefix))) {
    return content;
  }
  const firstTagName = new RegExp(TAG_PATTERN.source).exec(content)?.[1] ?? null;
  if (firstTagName !== null && content.trimStart().startsWith('<') && !HTML_TAG_NAMES.has(firstTagName)) {
    return `<p>${escapeBraces(escapeHtml(content.trim()))}</p>\n`;
  }
  return escapeUnknownTags(content, escapeHtml);
}

/**
 * HTML のタグでない名前のタグを文字にし、残りの「{」を文字参照にする
 *
 * @param html HTML の文字列
 * @param escapeHtml HTML の特別な文字を文字参照にする関数
 */
function escapeUnknownTags(
  html: string,
  escapeHtml: (text: string) => string,
): string
{
  const escaped = html.replace(TAG_PATTERN, (tag, name: string) => (HTML_TAG_NAMES.has(name) ? tag : escapeHtml(tag)));
  return escapeBraces(escaped);
}

/**
 * 「{」を文字参照にする（Vue がテンプレートの {{ }} として解釈しないようにするため）。
 *
 * @param html HTML の文字列
 */
function escapeBraces(
  html: string,
): string
{
  return html.replaceAll('{', '&#123;');
}
