// ドキュメントを管理している Git のサービス（Bitbucket、GitHub）。options の git_service.type で実装を選ぶ。
// CI（Continuous Integration）で動くときは、トークンの有無にかかわらず options に git_service がある。
// - 公開した URL を、コミットのビルドステータスなどに知らせる（access_token があるときだけ）
// - 公開するフォルダの外のファイルへのリンクを、リポジトリのファイルを表示する URL にする
import { DocsPressError } from '../errors/docs-press-error.ts';
import type { DocsPressOptions } from '../options/docs-press-options.ts';
import { createBitbucketGitService } from './bitbucket-git-service.ts';
import { createGithubGitService } from './github-git-service.ts';

export interface GitService {
  /**
   * 公開した URL を知らせられるか（options に access_token があるか）
   */
  readonly canReportPublishedUrl: boolean;
  /**
   * リポジトリのファイルを、options の commit の版で表示する URL の、パスより前の部分（末尾は「/」）。
   * 後ろにリポジトリのルートからのパス（URL としてエンコードしたもの）を続けて使う
   */
  readonly sourceFileBaseUrl: string;
  /**
   * 公開したページの URL を知らせる。canReportPublishedUrl が false なら何もしない。失敗しても例外は出さず、警告にとどめる（公開自体は済んでいるため）。
   *
   * @param url 公開したページ（index.html）の URL
   */
  reportPublishedUrl(
    url: string,
  ): Promise<void>;
}

/**
 * @param options options の git_service.<type>
 */
type GitServiceFactory = (options: unknown) => GitService;

const GIT_SERVICE_FACTORIES: Record<string, GitServiceFactory> = {
  bitbucket: createBitbucketGitService,
  github: createGithubGitService,
};

/**
 * options の git_service から、Git のサービスを作る。git_service がなければ null。
 *
 * @param gitServiceOptions options の git_service。なければ null
 * @throws DocsPressError 対応していない type の場合、git_service.<type> の形が誤っている場合
 */
export function createGitService(
  gitServiceOptions: DocsPressOptions['git_service'],
): GitService | null
{
  if (gitServiceOptions === null) {
    return null;
  }
  const { type } = gitServiceOptions;
  const factory = Object.hasOwn(GIT_SERVICE_FACTORIES, type) ? (GIT_SERVICE_FACTORIES[type] ?? null) : null;
  if (factory === null) {
    const supportedTypes = Object.keys(GIT_SERVICE_FACTORIES).join(', ');
    throw new DocsPressError(`options の git_service.type は次のいずれかにしてください: ${supportedTypes}`);
  }
  return factory(gitServiceOptions[type]);
}
