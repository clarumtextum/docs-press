// Bitbucket（Bitbucket Cloud）。公開したページの URL を、コミットのビルドステータスに書き込む。
// PR（Pull Request）の画面のビルドの一覧に項目が増え、クリックすると公開したページ（PR のプレビューなど）が開く。
import { createHash } from 'node:crypto';
import * as z from 'zod';
import { logInfo, logWarning } from '../log/log.ts';
import { nonEmptyString, optionalValue, parseOptions } from '../options/parse-options.ts';
import type { GitService } from './git-service.ts';
import { publishedPageName } from './published-page-name.ts';

const LOCATION = 'git_service.bitbucket';

const WEB_BASE_URL = 'https://bitbucket.org';

const API_BASE_URL = 'https://api.bitbucket.org/2.0';

/**
 * ビルドステータスの key の接頭辞。key は同じコミットの中でステータスを見分けるもので、同じ key で書き込むと上書きになる
 */
const KEY_PREFIX = 'docs-press-';
/**
 * key の長さには上限があるので、URL をそのまま使わず、URL のハッシュの先頭を使う
 */
const KEY_HASH_LENGTH = 16;

/**
 * API の応答を待つ上限（ミリ秒）。公開は済んでいるので、待ち続けて Pipelines を止めないようにする
 */
const REQUEST_TIMEOUT_MILLISECONDS = 10_000;

/**
 * 失敗したときにログに出す、応答の本文の長さの上限
 */
const ERROR_BODY_MAX_LENGTH = 300;

const bitbucketGitServiceOptionsSchema = z.strictObject({
  /**
   * ワークスペースとリポジトリ（例：my-workspace/my-repository）。Pipelines の BITBUCKET_REPO_FULL_NAME
   */
  repository: nonEmptyString().regex(/^[^/\s]+\/[^/\s]+$/),
  /**
   * ビルドしているコミット。ビルドステータスを書き込む先と、リポジトリのファイルへのリンクの版に使う。Pipelines の BITBUCKET_COMMIT
   */
  commit: nonEmptyString(),
  /**
   * Repository Access Token（スコープは Repositories: Read。新しいビルドステータスの作成は Read で足りる）。
   * なければビルドステータスは書き込まない
   */
  access_token: optionalValue(nonEmptyString()),
});

type BitbucketGitServiceOptions = z.infer<typeof bitbucketGitServiceOptionsSchema>;
/**
 * options の JSON に書く形（検証・変換の前）
 */
export type BitbucketGitServiceOptionsInput = z.input<typeof bitbucketGitServiceOptionsSchema>;

/**
 * ビルドステータスを作る API（POST /repositories/{workspace}/{repo_slug}/commit/{commit}/statuses/build）に送る本文。
 * Bitbucket には公式の型定義がないので、API のドキュメント
 * （https://developer.atlassian.com/cloud/bitbucket/rest/api-group-commit-statuses/）の項目のうち、使うものだけを書く。
 */
interface BuildStatus {
  /**
   * 同じコミットの中でステータスを見分けるもの。同じ key で書き込むと上書きになる
   */
  key: string;
  state: 'SUCCESSFUL' | 'FAILED' | 'INPROGRESS' | 'STOPPED';
  /**
   * ビルドの一覧に出す名前
   */
  name: string;
  description: string;
  /**
   * ビルドの一覧の項目をクリックしたときに開く URL
   */
  url: string;
}

/**
 * Bitbucket の Git のサービスを作る。
 *
 * @param options options の git_service.bitbucket
 * @throws DocsPressError options の形が誤っている場合
 */
export function createBitbucketGitService(
  options: unknown,
): GitService
{
  const bitbucketOptions = parseOptions(bitbucketGitServiceOptionsSchema, options ?? {}, LOCATION);
  return {
    canReportPublishedUrl: bitbucketOptions.access_token !== null,
    // リンク先が後から変わらないよう、ブランチではなくコミットで指す
    sourceFileBaseUrl: `${WEB_BASE_URL}/${bitbucketOptions.repository}/src/${encodeURIComponent(bitbucketOptions.commit)}/`,
    /**
     * 公開したページの URL を、コミットのビルドステータスとして書く。アクセストークンがなければ何もしない。
     *
     * @param url 公開したページの URL
     */
    async reportPublishedUrl(
      url: string,
    ): Promise<void>
    {
      const accessToken = bitbucketOptions.access_token;
      if (accessToken === null) {
        return;
      }
      await writeBuildStatus(bitbucketOptions, accessToken, url);
    },
  };
}

/**
 * Bitbucket の API で、コミットにビルドステータスを書く。失敗しても警告だけ出す。
 *
 * @param options options の git_service.bitbucket
 * @param accessToken Bitbucket の API（Application Programming Interface）のアクセストークン
 * @param url 公開したページの URL
 */
async function writeBuildStatus(
  options: BitbucketGitServiceOptions,
  accessToken: string,
  url: string,
): Promise<void>
{
  const endpoint = `${API_BASE_URL}/repositories/${options.repository}/commit/${encodeURIComponent(options.commit)}/statuses/build`;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildStatus(url)),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
    });
    if (!response.ok) {
      // 応答の本文には、トークンは含まれない
      const body = (await response.text()).slice(0, ERROR_BODY_MAX_LENGTH);
      logWarning(`ビルドステータスを書き込めませんでした: HTTP ${response.status} ${body}`);
      return;
    }
    logInfo('ビルドステータスに、公開したページの URL を書き込みました');
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    logWarning(`ビルドステータスを書き込めませんでした: ${message}`);
  }
}

/**
 * 書き込むビルドステータス。key は URL ごとに分ける（同じコミットを master とプレビューの両方で公開しても、別の項目にするため）。
 *
 * @param url 公開したページの URL
 */
function buildStatus(
  url: string,
): BuildStatus
{
  return {
    key: `${KEY_PREFIX}${createHash('sha256').update(url).digest('hex').slice(0, KEY_HASH_LENGTH)}`,
    state: 'SUCCESSFUL',
    name: publishedPageName(url),
    description: 'docs-press で公開したページ',
    url,
  };
}
