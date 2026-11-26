// 公開先。options の web_publisher.type で実装を選ぶ。
import { DocsPressError } from '../errors/docs-press-error.ts';
import type { DocsPressOptions } from '../options/docs-press-options.ts';
import { createLocalPublisher } from './local-publisher.ts';
import { createS3Publisher } from './s3-publisher.ts';

export interface WebPublisher {
  /**
   * サイトを配信する URL のパス（VitePress の base）。先頭と末尾に「/」を付ける（例：/docs/press/main/）。
   * VitePress は JS や CSS、ページへのリンクを base からの絶対パスで出力するので、配信する場所とそろえる必要がある。
   */
  readonly base: string;

  /**
   * ビルドの出力を公開する。
   *
   * @param artifactDirectory ビルドの出力のフォルダ
   * @returns 公開したページ（index.html）の URL。URL で閲覧する公開先でなければ null
   */
  publish(
    artifactDirectory: string,
  ): Promise<string | null>;
}

/**
 * @param options options の web_publisher.<type>
 * @param documentsDirectory 公開するフォルダの絶対パス（公開先と重ならないかを確かめるため）
 */
type WebPublisherFactory = (options: unknown, documentsDirectory: string) => WebPublisher;

const WEB_PUBLISHER_FACTORIES: Record<string, WebPublisherFactory> = {
  local: createLocalPublisher,
  s3: createS3Publisher,
};

/**
 * options の web_publisher から公開先を作る。web_publisher.<type> の中身の検証は、各公開先の実装が行う。
 *
 * @param webPublisherOptions options の web_publisher
 * @param documentsDirectory 公開するフォルダの絶対パス
 * @throws DocsPressError 対応していない type の場合、web_publisher.<type> の形が誤っている場合
 */
export function createWebPublisher(
  webPublisherOptions: DocsPressOptions['web_publisher'],
  documentsDirectory: string,
): WebPublisher
{
  const { type } = webPublisherOptions;
  const factory = Object.hasOwn(WEB_PUBLISHER_FACTORIES, type) ? (WEB_PUBLISHER_FACTORIES[type] ?? null) : null;
  if (factory === null) {
    const supportedTypes = Object.keys(WEB_PUBLISHER_FACTORIES).join(', ');
    throw new DocsPressError(`options の web_publisher.type は次のいずれかにしてください: ${supportedTypes}`);
  }
  return factory(webPublisherOptions[type], documentsDirectory);
}
