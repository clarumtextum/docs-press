import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { createGithubGitService } from '../../src/git-service/github-git-service.ts';
import { captureLogs } from '../helpers/capture-logs.ts';

const OPTIONS = { repository: 'my-org/my-repository', commit: '0123abcd', access_token: 'secret-access-token' };

const PREVIEW_URL = 'https://d111111abcdef8.cloudfront.net/docs/press/preview/pr-12/index.html';

describe('createGithubGitService', () => {
  it('コミットのステータスに、公開したページの URL を書き込む', async (context) => {
    const { requests, logs } = mockFetch(context, () => new Response('{}', { status: 201 }));
    await createGithubGitService(OPTIONS).reportPublishedUrl(PREVIEW_URL);

    assert.equal(requests.length, 1);
    const [request] = requests;
    assert.equal(request?.url, 'https://api.github.com/repos/my-org/my-repository/statuses/0123abcd');
    assert.equal(request?.init.method, 'POST');
    assert.deepEqual(request?.init.headers, {
      Authorization: 'Bearer secret-access-token',
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'docs-press',
      'X-GitHub-Api-Version': '2022-11-28',
    });
    assert.deepEqual(JSON.parse(String(request?.init.body)), {
      state: 'success',
      target_url: PREVIEW_URL,
      description: 'docs-press で公開したページ',
      context: 'ドキュメント（docs/press/preview/pr-12）',
    });
    assert.deepEqual(logs, ['[docs-press] コミットのステータスに、公開したページの URL を書き込みました']);
  });

  it('context は公開先ごとに分ける（バケットのルートなら「/」）', async (context) => {
    const { requests } = mockFetch(context, () => new Response('{}', { status: 201 }));
    const gitService = createGithubGitService(OPTIONS);
    await gitService.reportPublishedUrl('https://d111111abcdef8.cloudfront.net/docs/press/main/index.html');
    await gitService.reportPublishedUrl('https://docs.example.com/index.html');
    const contexts = requests.map((request) => JSON.parse(String(request.init.body)).context);
    assert.deepEqual(contexts, ['ドキュメント（docs/press/main）', 'ドキュメント（/）']);
  });

  it('コミットは URL のパスとしてエンコードする', async (context) => {
    const { requests } = mockFetch(context, () => new Response('{}', { status: 201 }));
    await createGithubGitService({ ...OPTIONS, commit: 'a/b' }).reportPublishedUrl(PREVIEW_URL);
    assert.match(requests[0]?.url ?? '', /\/statuses\/a%2Fb$/);
  });

  it('HTTP のエラーは、警告にとどめる（公開は済んでいるため）', async (context) => {
    const { logs } = mockFetch(context, () => new Response('x'.repeat(1000), { status: 403 }));
    await createGithubGitService(OPTIONS).reportPublishedUrl(PREVIEW_URL);
    assert.equal(logs.length, 1);
    // 応答の本文は 300 文字までにする
    assert.equal(logs[0], `[docs-press] 警告: コミットのステータスを書き込めませんでした: HTTP 403 ${'x'.repeat(300)}`);
  });

  it('通信の失敗も、警告にとどめる。トークンはログに出さない', async (context) => {
    const { logs } = mockFetch(context, () => {
      throw new TypeError('fetch failed');
    });
    await createGithubGitService(OPTIONS).reportPublishedUrl(PREVIEW_URL);
    assert.deepEqual(logs, ['[docs-press] 警告: コミットのステータスを書き込めませんでした: TypeError: fetch failed']);
    assert.ok(logs.every((log) => !log.includes(OPTIONS.access_token)));
  });

  it('access_token がなければ、ステータスを書き込まない', async (context) => {
    const { requests, logs } = mockFetch(context, () => new Response('{}', { status: 201 }));
    const gitService = createGithubGitService({ repository: OPTIONS.repository, commit: OPTIONS.commit });
    assert.equal(gitService.canReportPublishedUrl, false);
    await gitService.reportPublishedUrl(PREVIEW_URL);
    assert.deepEqual(requests, []);
    assert.deepEqual(logs, []);
    assert.equal(createGithubGitService(OPTIONS).canReportPublishedUrl, true);
  });

  it('リポジトリのファイルを、コミットの版で表示する URL の、パスより前の部分を返す', () => {
    assert.equal(createGithubGitService(OPTIONS).sourceFileBaseUrl, 'https://github.com/my-org/my-repository/blob/0123abcd/');
    // コミットは URL のパスとしてエンコードする
    assert.equal(createGithubGitService({ ...OPTIONS, commit: 'a/b' }).sourceFileBaseUrl, 'https://github.com/my-org/my-repository/blob/a%2Fb/');
  });

  it('options の形が誤っていれば止める', () => {
    assert.throws(() => createGithubGitService({ ...OPTIONS, repository: 'my-repository' }), {
      name: 'DocsPressError',
      message: 'options の git_service.github.repository が正しくありません',
    });
    assert.throws(() => createGithubGitService(undefined), { message: /^options の git_service\.github\.repository がありません/ });
  });
});

/**
 * fetch を差し替え、送ったリクエストと、出したログを集める
 *
 * @param context テストの context（終わりに fetch を元に戻すため）
 * @param respond fetch の応答を作る関数
 */
function mockFetch(
  context: TestContext,
  respond: () => Response,
): {
  requests: {
    url: string;
    init: RequestInit;
  }[];
  logs: string[];
}
{
  const requests: {
    url: string;
    init: RequestInit;
  }[] = [];
  context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return respond();
  });
  return { requests, logs: captureLogs(context) };
}
