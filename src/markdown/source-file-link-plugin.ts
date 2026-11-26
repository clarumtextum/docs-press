// markdown-it のプラグイン。公開するフォルダの外にあるファイル（ソースコードなど）への相対リンクを、Git のサービス
// （Bitbucket、GitHub）でそのファイルを表示する URL に書き換える。外のファイルはサイトのページにならないので、
// そのままでは VitePress がリンク切れ（dead link）としてビルドを止めるため。
//
// - 書き換えるのは、リンク先が公開するフォルダの外で、リポジトリの中にあり、実際に存在するものだけ。
//   リポジトリの外を指すものと、存在しないものは書き換えず、今までどおり VitePress がリンク切れとして扱う。
// - options に git_service がない（ローカルの build や dev）ときは URL を作れないので、警告を出し、リンクを外して文字だけを出す。
// - 画像（![]()）は扱わない。
// - VitePress は、リンク切れの確認と、外部リンクへの target="_blank" の付与を、HTML にするとき（renderer）に行う。
//   その前（core のルール）で href を書き換えるので、書き換えたリンクは外部リンクとして扱われる。
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { MarkdownRenderer } from 'vitepress';
import * as z from 'zod';
import { isSameOrInside } from '../documents/copy-documents.ts';
import { logWarning } from '../log/log.ts';
import type { SourceFileLinkSettings } from './source-file-link-settings.ts';

/**
 * markdown-it の core のルールが受け取る状態と、トークン。markdown-it を直接の依存に加えず、VitePress の型から取り出す
 */
type CoreState = Parameters<Parameters<MarkdownRenderer['core']['ruler']['push']>[1]>[0];
type Token = CoreState['tokens'][number];

/**
 * VitePress が md ごとに渡す env のうち、使うもの。relativePath は srcDir（作業フォルダ）からの相対パスで、公開するフォルダからの相対パスと同じ
 */
const markdownEnvironmentSchema = z.object({ relativePath: z.string().min(1) });

/**
 * スキーム（https: や mailto: など）か「//」で始まるリンク。外部のリンクなので扱わない
 */
const EXTERNAL_LINK_PATTERN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * リンクの、パスの後ろの部分（?query や #fragment）。書き換えた URL の後ろにそのまま付ける（GitHub の #L10 など）
 */
const LINK_SUFFIX_PATTERN = /[?#].*$/s;

/**
 * VitePress の markdown.config から使う。
 *
 * @param markdown VitePress の markdown-it
 * @param settings readSourceFileLinkSettings で読んだ設定
 */
export function sourceFileLinkPlugin(
  markdown: MarkdownRenderer,
  settings: SourceFileLinkSettings,
): void
{
  // VitePress は同じ md を何度か HTML にする（クライアント用、サーバー用、検索用）ので、同じ警告は 1 回だけ出す
  const warnedMessages = new Set<string>();
  /**
   * 同じ警告は 1 回だけ出す。
   *
   * @param message 出す警告
   */
  function warnOnce(
    message: string,
  ): void
  {
    if (!warnedMessages.has(message)) {
      warnedMessages.add(message);
      logWarning(message);
    }
  }
  markdown.core.ruler.push('source_file_link', (state) => {
    const environment = markdownEnvironmentSchema.safeParse(state.env);
    if (!environment.success) {
      return;
    }
    const pagePath = join(settings.documents_directory, environment.data.relativePath);
    for (const token of state.tokens) {
      if (token.children !== null) {
        token.children = rewriteLinks(token.children, pagePath, settings, warnOnce);
      }
    }
  });
}

/**
 * インラインのトークンの中のリンクを書き換える。
 *
 * @param tokens インラインのトークン
 * @param pagePath リンクを書いた md の、公開するフォルダの中での絶対パス
 * @param settings readSourceFileLinkSettings で読んだ設定
 * @param warn 警告を出す関数
 * @returns 書き換えたトークン。URL を作れないリンクは、link_open と link_close を除いて文字だけにする
 */
function rewriteLinks(
  tokens: Token[],
  pagePath: string,
  settings: SourceFileLinkSettings,
  warn: (message: string) => void,
): Token[]
{
  const result: Token[] = [];
  // リンクは入れ子にならないので、外すリンクの link_close は、次に来る link_close
  let removingLink = false;
  for (const token of tokens) {
    if (token.type === 'link_close' && removingLink) {
      removingLink = false;
      continue;
    }
    const href = token.type === 'link_open' ? token.attrGet('href') : null;
    const target = href === null ? null : outsideTarget(href, pagePath, settings);
    if (target === null) {
      result.push(token);
      continue;
    }
    if (settings.source_file_base_url === null) {
      const displayPath = relative(settings.repository_directory, pagePath);
      warn(
        `${displayPath}: 公開するフォルダの外のファイルへのリンク（${target.repositoryPath}）は、` +
          'options に git_service がないので、リンクにせず文字だけを出します',
      );
      removingLink = true;
      continue;
    }
    token.attrSet('href', `${settings.source_file_base_url}${encodePath(target.repositoryPath)}${target.suffix}`);
    result.push(token);
  }
  return result;
}

/**
 * href が、公開するフォルダの外で、リポジトリの中にある、存在するファイルかフォルダを指していれば、その場所を返す。
 *
 * @param href リンクの href
 * @param pagePath リンクを書いた md の、公開するフォルダの中での絶対パス
 * @param settings readSourceFileLinkSettings で読んだ設定
 * @returns repositoryPath はリポジトリのルートからのパス（区切りは「/」）、suffix は href の ?query や #fragment
 */
function outsideTarget(
  href: string,
  pagePath: string,
  settings: SourceFileLinkSettings,
): {
  repositoryPath: string;
  suffix: string;
} | null
{
  if (href === '' || href.startsWith('#') || href.startsWith('/') || EXTERNAL_LINK_PATTERN.test(href)) {
    return null;
  }
  const suffix = LINK_SUFFIX_PATTERN.exec(href)?.[0] ?? '';
  const path = decodePath(href.slice(0, href.length - suffix.length));
  if (path === null) {
    return null;
  }
  const targetPath = resolve(dirname(pagePath), path);
  if (
    isSameOrInside(targetPath, settings.documents_directory) ||
    !isSameOrInside(targetPath, settings.repository_directory) ||
    !existsSync(targetPath)
  ) {
    return null;
  }
  return { repositoryPath: relative(settings.repository_directory, targetPath).split(sep).join('/'), suffix };
}

/**
 * markdown-it は href を URL としてエンコードする（日本語のファイル名など）ので、ファイルのパスに戻す。
 *
 * @param path href のパスの部分
 * @returns 戻せない（壊れた「%」を含む）場合は null
 */
function decodePath(
  path: string,
): string | null
{
  try {
    return decodeURI(path);
  } catch {
    return null;
  }
}

/**
 * パスを、URL のパスとしてエンコードする（区切りの「/」は残す）
 *
 * @param path ファイルのパス（区切りは「/」）
 */
function encodePath(
  path: string,
): string
{
  return path.split('/').map(encodeURIComponent).join('/');
}
