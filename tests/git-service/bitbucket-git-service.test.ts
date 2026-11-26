import assert from 'node:assert/strict';
import { describe, it, type TestContext } from 'node:test';
import { createBitbucketGitService } from '../../src/git-service/bitbucket-git-service.ts';
import { captureLogs } from '../helpers/capture-logs.ts';

const OPTIONS = { repository: 'my-workspace/my-repository', commit: '0123abcd', access_token: 'secret-access-token' };

const PREVIEW_URL = 'https://d111111abcdef8.cloudfront.net/docs/press/preview/pr-12/index.html';

describe('createBitbucketGitService', () => {
  it('コミットのビルドステータスに、公開したページの URL を書き込む', async (context) => {
    const { requests, logs } = mockFetch(context, () => new Response('{}', { status: 201 }));
    await createBitbucketGitService(OPTIONS).reportPublishedUrl(PREVIEW_URL);

    assert.equal(requests.length, 1);
    const [request] = requests;
    assert.equal(request?.url, 'https://api.bitbucket.org/2.0/repositories/my-workspace/my-repository/commit/0123abcd/statuses/build');
    assert.equal(request?.init.method, 'POST');
    assert.deepEqual(request?.init.headers, { Authorization: 'Bearer secret-access-token', 'Content-Type': 'application/json' });
    const { key, ...status } = JSON.parse(String(request?.init.body));
    assert.match(key, /^docs-press-[0-9a-f]{16}$/);
    assert.deepEqual(status, {
      state: 'SUCCESSFUL',
      name: 'ドキュメント（docs/press/preview/pr-12）',
      description: 'docs-press で公開したページ',
      url: PREVIEW_URL,
    });
    assert.deepEqual(logs, ['[docs-press] ビルドステータスに、公開したページの URL を書き込みました']);
  });

  it('key は URL ごとに分ける（同じ URL なら同じ key で上書きする）', async (context) => {
    const { requests } = mockFetch(context, () => new Response('{}', { status: 201 }));
    const gitService = createBitbucketGitService(OPTIONS);
    await gitService.reportPublishedUrl(PREVIEW_URL);
    await gitService.reportPublishedUrl(PREVIEW_URL);
    await gitService.reportPublishedUrl('https://d111111abcdef8.cloudfront.net/docs/press/main/index.html');
    const keys = requests.map((request) => JSON.parse(String(request.init.body)).key);
    assert.equal(keys[0], keys[1]);
    assert.notEqual(keys[0], keys[2]);
  });

  it('バケットのルートに公開したときの name は「/」', async (context) => {
    const { requests } = mockFetch(context, () => new Response('{}', { status: 201 }));
    await createBitbucketGitService(OPTIONS).reportPublishedUrl('https://docs.example.com/index.html');
    assert.equal(JSON.parse(String(requests[0]?.init.body)).name, 'ドキュメント（/）');
  });

  it('コミットは URL のパスとしてエンコードする', async (context) => {
    const { requests } = mockFetch(context, () => new Response('{}', { status: 201 }));
    await createBitbucketGitService({ ...OPTIONS, commit: 'a/b' }).reportPublishedUrl(PREVIEW_URL);
    assert.match(requests[0]?.url ?? '', /\/commit\/a%2Fb\/statuses\/build$/);
  });

  it('HTTP のエラーは、警告にとどめる（公開は済んでいるため）', async (context) => {
    const { logs } = mockFetch(context, () => new Response('x'.repeat(1000), { status: 403 }));
    await createBitbucketGitService(OPTIONS).reportPublishedUrl(PREVIEW_URL);
    assert.equal(logs.length, 1);
    // 応答の本文は 300 文字までにする
    assert.equal(logs[0], `[docs-press] 警告: ビルドステータスを書き込めませんでした: HTTP 403 ${'x'.repeat(300)}`);
  });

  it('通信の失敗も、警告にとどめる。トークンはログに出さない', async (context) => {
    const { logs } = mockFetch(context, () => {
      throw new TypeError('fetch failed');
    });
    await createBitbucketGitService(OPTIONS).reportPublishedUrl(PREVIEW_URL);
    assert.deepEqual(logs, ['[docs-press] 警告: ビルドステータスを書き込めませんでした: TypeError: fetch failed']);
    assert.ok(logs.every((log) => !log.includes(OPTIONS.access_token)));
  });

  it('access_token がなければ、ビルドステータスを書き込まない', async (context) => {
    const { requests, logs } = mockFetch(context, () => new Response('{}', { status: 201 }));
    const gitService = createBitbucketGitService({ repository: OPTIONS.repository, commit: OPTIONS.commit });
    assert.equal(gitService.canReportPublishedUrl, false);
    await gitService.reportPublishedUrl(PREVIEW_URL);
    assert.deepEqual(requests, []);
    assert.deepEqual(logs, []);
    assert.equal(createBitbucketGitService(OPTIONS).canReportPublishedUrl, true);
  });

  it('リポジトリのファイルを、コミットの版で表示する URL の、パスより前の部分を返す', () => {
    assert.equal(createBitbucketGitService(OPTIONS).sourceFileBaseUrl, 'https://bitbucket.org/my-workspace/my-repository/src/0123abcd/');
    // コミットは URL のパスとしてエンコードする
    assert.equal(createBitbucketGitService({ ...OPTIONS, commit: 'a/b' }).sourceFileBaseUrl, 'https://bitbucket.org/my-workspace/my-repository/src/a%2Fb/');
  });

  it('options の形が誤っていれば止める', () => {
    assert.throws(() => createBitbucketGitService({ ...OPTIONS, repository: 'my-repository' }), {
      name: 'DocsPressError',
      message: 'options の git_service.bitbucket.repository が正しくありません',
    });
    assert.throws(() => createBitbucketGitService(undefined), { message: /^options の git_service\.bitbucket\.repository がありません/ });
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
