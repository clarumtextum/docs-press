// GitHub。公開したページの URL を、コミットのステータス（Commit Status）に書き込む。
// PR（Pull Request）の画面のチェックの一覧に項目が増え、「Details」をクリックすると公開したページ（PR のプレビューなど）が開く。
import * as z from 'zod';
import { logInfo, logWarning } from '../log/log.ts';
import { nonEmptyString, optionalValue, parseOptions } from '../options/parse-options.ts';
import type { GitService } from './git-service.ts';
import { publishedPageName } from './published-page-name.ts';

const LOCATION = 'git_service.github';

const WEB_BASE_URL = 'https://github.com';

const API_BASE_URL = 'https://api.github.com';
/**
 * GitHub の REST API の版。指定しないと既定の版になり、将来の既定の変更で動きが変わりうるので固定する
 */
const API_VERSION = '2022-11-28';
/**
 * GitHub の REST API は User-Agent のないリクエストを拒むので、明示する
 */
const USER_AGENT = 'docs-press';

/**
 * API の応答を待つ上限（ミリ秒）。公開は済んでいるので、待ち続けて GitHub Actions を止めないようにする
 */
const REQUEST_TIMEOUT_MILLISECONDS = 10_000;

/**
 * 失敗したときにログに出す、応答の本文の長さの上限
 */
const ERROR_BODY_MAX_LENGTH = 300;

const githubGitServiceOptionsSchema = z.strictObject({
  /**
   * オーナーとリポジトリ（例：my-org/my-repository）。GitHub Actions の GITHUB_REPOSITORY
   */
  repository: nonEmptyString().regex(/^[^/\s]+\/[^/\s]+$/),
  /**
   * ビルドしているコミット。ステータスを書き込む先と、リポジトリのファイルへのリンクの版に使う。PR では、マージコミット（GITHUB_SHA）ではなく PR の先頭のコミットにする（PR の画面に出るのはそちらのため）
   */
  commit: nonEmptyString(),
  /**
   * GitHub Actions の GITHUB_TOKEN（job の permissions に statuses: write が要る）。なければステータスは書き込まない
   */
  access_token: optionalValue(nonEmptyString()),
});

type GithubGitServiceOptions = z.infer<typeof githubGitServiceOptionsSchema>;
/**
 * options の JSON に書く形（検証・変換の前）
 */
export type GithubGitServiceOptionsInput = z.input<typeof githubGitServiceOptionsSchema>;

/**
 * ステータスを作る API（POST /repos/{owner}/{repo}/statuses/{sha}）に送る本文。
 * Octokit の型定義を依存に加えず、API のドキュメント
 * （https://docs.github.com/en/rest/commits/statuses）の項目のうち、使うものだけを書く。
 */
interface CommitStatus {
  state: 'success' | 'failure' | 'error' | 'pending';
  /**
   * チェックの一覧の「Details」をクリックしたときに開く URL
   */
  target_url: string;
  description: string;
  /**
   * チェックの一覧に出す名前。同じコミットの中でステータスを見分けるもので、同じ context で書き込むと上書きになる
   */
  context: string;
}

/**
 * GitHub の Git のサービスを作る。
 *
 * @param options options の git_service.github
 * @throws DocsPressError options の形が誤っている場合
 */
export function createGithubGitService(
  options: unknown,
): GitService
{
  const githubOptions = parseOptions(githubGitServiceOptionsSchema, options ?? {}, LOCATION);
  return {
    canReportPublishedUrl: githubOptions.access_token !== null,
    // リンク先が後から変わらないよう、ブランチではなくコミットで指す
    sourceFileBaseUrl: `${WEB_BASE_URL}/${githubOptions.repository}/blob/${encodeURIComponent(githubOptions.commit)}/`,
    /**
     * 公開したページの URL を、コミットのステータスとして書く。アクセストークンがなければ何もしない。
     *
     * @param url 公開したページの URL
     */
    async reportPublishedUrl(
      url: string,
    ): Promise<void>
    {
      const accessToken = githubOptions.access_token;
      if (accessToken === null) {
        return;
      }
      await writeCommitStatus(githubOptions, accessToken, url);
    },
  };
}

/**
 * GitHub の API で、コミットにステータスを書く。失敗しても警告だけ出す。
 *
 * @param options options の git_service.github
 * @param accessToken GitHub の API のアクセストークン
 * @param url 公開したページの URL
 */
async function writeCommitStatus(
  options: GithubGitServiceOptions,
  accessToken: string,
  url: string,
): Promise<void>
{
  const endpoint = `${API_BASE_URL}/repos/${options.repository}/statuses/${encodeURIComponent(options.commit)}`;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        'X-GitHub-Api-Version': API_VERSION,
      },
      body: JSON.stringify(commitStatus(url)),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok) {
      // 応答の本文には、トークンは含まれない
      const body = (await response.text()).slice(0, ERROR_BODY_MAX_LENGTH);
      logWarning(`コミットのステータスを書き込めませんでした: HTTP ${response.status} ${body}`);
      return;
    }
    logInfo('コミットのステータスに、公開したページの URL を書き込みました');
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    logWarning(`コミットのステータスを書き込めませんでした: ${message}`);
  }
}

/**
 * 書き込むステータス。context は公開先ごとに分ける（同じコミットを master とプレビューの両方で公開しても、別の項目にするため）
 *
 * @param url 公開したページの URL
 */
function commitStatus(
  url: string,
): CommitStatus
{
  return {
    state: 'success',
    target_url: url,
    description: 'docs-press で公開したページ',
    context: publishedPageName(url),
  };
}
