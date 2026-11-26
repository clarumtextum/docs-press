// github-actions-options.ts は、引数と環境変数を読んで標準出力に出すスクリプトなので、別のプロセスとして実行して確かめる。
// OIDC のトークンの発行は、テストの中で立てた HTTP サーバーで受ける。
// サーバーが応答できるよう、spawnSync ではなく spawn で実行する（spawnSync はテストのプロセスを止めるため）。
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { APP_DIRECTORY } from '../src/work-directory/work-directories.ts';
import { createTemporaryDirectory, writeFiles } from './helpers/temporary-directory.ts';

const SCRIPT = join(APP_DIRECTORY, 'github-actions-options.ts');

const ARGUMENTS = [
  '--documents-directory',
  'documents',
  '--s3-prefix',
  'docs/press/main',
];

const ENVIRONMENT = {
  DOCS_PRESS_S3_BUCKET: 'docs-bucket',
  DOCS_PRESS_AWS_REGION: 'ap-northeast-1',
  DOCS_PRESS_AWS_ACCESS_KEY_ID: 'secret-access-key-id',
  DOCS_PRESS_AWS_SECRET_ACCESS_KEY: 'secret-secret-access-key',
  GITHUB_REPOSITORY: 'my-org/my-project',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_SHA: '0123abcd',
};

const ROLE_ARN = 'arn:aws:iam::123456789012:role/docs-press';
const REQUEST_TOKEN = 'secret-request-token';

describe('github-actions-options.ts', () => {
  /**
   * OIDC のトークンを発行するサーバー。応答はテストごとに respond で決める
   */
  let server: Server;
  let respond: (request: IncomingMessage, response: ServerResponse) => void;
  let requests: IncomingMessage[];

  before(async () => {
    server = createServer((request, response) => {
      requests.push(request);
      respond(request, response);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  });

  after(() => {
    server.close();
  });

  /**
   * IAM ロールで認証するときの環境変数。ACTIONS_ID_TOKEN_REQUEST_URL はテストのサーバーに向ける
   */
  function roleEnvironment(): Record<string, string> {
    const { port } = addressInfo(server.address());
    return {
      ...ENVIRONMENT,
      DOCS_PRESS_AWS_ROLE_ARN: ROLE_ARN,
      ACTIONS_ID_TOKEN_REQUEST_URL: `http://127.0.0.1:${port}/token?api-version=2.0`,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN,
    };
  }

  /**
   * トークンを返す偽のサーバーの応答を決め、受けたリクエストの記録を空にする。
   *
   * @param status トークンの応答の HTTP（Hypertext Transfer Protocol）のステータスコード
   * @param body トークンの応答の本文
   */
  function respondWith(
    status: number,
    body: string,
  ): void
  {
    requests = [];
    respond = (_request, response) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(body);
    };
  }

  it('アクセスキーで認証する options を出す', async () => {
    const result = await run(ARGUMENTS, {
      ...ENVIRONMENT,
      DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID: 'E2QWRUHAPOMQZL',
      DOCS_PRESS_BASE_URL: 'https://d111111abcdef8.cloudfront.net',
    });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {
      documents_directory: 'documents',
      git_service: { type: 'github', github: { repository: 'my-org/my-project', commit: '0123abcd', access_token: null } },
      web_publisher: {
        type: 's3',
        s3: {
          bucket: 'docs-bucket',
          prefix: 'docs/press/main',
          region: 'ap-northeast-1',
          cloudfront_distribution_id: 'E2QWRUHAPOMQZL',
          base_url: 'https://d111111abcdef8.cloudfront.net',
          credentials: {
            access_key_id: 'secret-access-key-id',
            secret_access_key: 'secret-secret-access-key',
          },
        },
      },
    });
  });

  it('値のない項目は null にする。空文字列の変数は未設定と同じ', async () => {
    const result = await run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_BASE_URL: '', DOCS_PRESS_AWS_ROLE_ARN: '' });
    assert.equal(result.status, 0);
    const options = JSON.parse(result.stdout);
    assert.equal(options.web_publisher.s3.base_url, null);
    assert.equal(options.web_publisher.s3.cloudfront_distribution_id, null);
    assert.equal(options.git_service.github.access_token, null);
  });

  it('--s3-prefix は空文字列でもよい（バケットのルート）', async () => {
    const result = await run(['--documents-directory', 'documents', '--s3-prefix', ''], ENVIRONMENT);
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).web_publisher.s3.prefix, '');
  });

  it('DOCS_PRESS_AWS_ROLE_ARN があれば、OIDC のトークンを発行して IAM ロールで認証し、アクセスキーは出さない', async () => {
    respondWith(200, JSON.stringify({ value: 'secret-oidc-token' }));
    const result = await run(ARGUMENTS, roleEnvironment());
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).web_publisher.s3.credentials, {
      role_arn: ROLE_ARN,
      web_identity_token: 'secret-oidc-token',
    });
    assert.equal(requests.length, 1);
    const request = requests[0];
    assert.ok(request);
    assert.equal(request.headers.authorization, `Bearer ${REQUEST_TOKEN}`);
    // ACTIONS_ID_TOKEN_REQUEST_URL にもとからある問い合わせの項目は残す
    const url = new URL(request.url ?? '', 'http://127.0.0.1');
    assert.equal(url.searchParams.get('api-version'), '2.0');
    assert.equal(url.searchParams.get('audience'), 'sts.amazonaws.com');
  });

  it('OIDC のトークンの iss、aud、sub をログ（標準エラー出力）に出し、トークンそのものとほかの値は出さない', async () => {
    const token = fakeJwt({
      iss: 'https://token.actions.githubusercontent.com',
      aud: 'sts.amazonaws.com',
      sub: 'repo:my-org@123/my-project@456:ref:refs/heads/master',
      actor: 'secret-actor',
    });
    respondWith(200, JSON.stringify({ value: token }));
    const result = await run(ARGUMENTS, roleEnvironment());
    assert.equal(result.status, 0);
    assert.equal(
      result.stderr,
      '[docs-press] OIDC のトークンの値（IAM ロールの信頼ポリシーの条件と比べる）:\n' +
        '[docs-press]   iss: https://token.actions.githubusercontent.com\n' +
        '[docs-press]   aud: sts.amazonaws.com\n' +
        '[docs-press]   sub: repo:my-org@123/my-project@456:ref:refs/heads/master\n',
    );
    // 標準出力は options の JSON だけ
    assert.equal(JSON.parse(result.stdout).web_publisher.s3.credentials.web_identity_token, token);
  });

  it('aud が配列ならつないで出し、ない値は「（なし）」と出す', async () => {
    respondWith(200, JSON.stringify({ value: fakeJwt({ aud: ['sts.amazonaws.com', 'other'], sub: 1 }) }));
    const result = await run(ARGUMENTS, roleEnvironment());
    assert.equal(result.status, 0);
    assert.match(result.stderr, /^\[docs-press\] {3}iss: （なし）$/m);
    assert.match(result.stderr, /^\[docs-press\] {3}aud: sts\.amazonaws\.com, other$/m);
    assert.match(result.stderr, /^\[docs-press\] {3}sub: （なし）$/m);
  });

  it('OIDC のトークンの中身を読み取れなくても、警告だけ出して続け、トークンは出さない', async () => {
    for (const token of ['secret-not-jwt', 'secret.!!!.secret', `secret.${Buffer.from('[1]').toString('base64url')}.secret`]) {
      respondWith(200, JSON.stringify({ value: token }));
      const result = await run(ARGUMENTS, roleEnvironment());
      assert.equal(result.status, 0);
      assert.equal(result.stderr, '[docs-press] 警告: OIDC のトークンの中身（iss、aud、sub）を読み取れませんでした\n');
      assert.equal(JSON.parse(result.stdout).web_publisher.s3.credentials.web_identity_token, token);
    }
  });

  it('OIDC のトークンを発行できなければ、応答の中身を出さずに止める', async () => {
    for (const [status, body] of [
      [403, JSON.stringify({ message: 'secret-response' })],
      [200, JSON.stringify({ other: 'secret-response' })],
      [200, 'secret-response'],
    ] as const) {
      respondWith(status, body);
      const result = await run(ARGUMENTS, roleEnvironment());
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^エラー: OIDC のトークンを発行できませんでした（.*）\n$/);
      assert.doesNotMatch(result.stderr, /secret-/);
      assert.equal(result.stdout, '');
    }
  });

  it('IAM ロールを使うのに OIDC の問い合わせ先がなければ（permissions: id-token: write がない）止める', async () => {
    const result = await run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_AWS_ROLE_ARN: ROLE_ARN });
    assert.equal(result.status, 1);
    assert.equal(
      result.stderr,
      'エラー: DOCS_PRESS_AWS_ROLE_ARN を使うには、job に permissions: id-token: write を指定してください' +
        '（ACTIONS_ID_TOKEN_REQUEST_URL、ACTIONS_ID_TOKEN_REQUEST_TOKEN がありません）\n',
    );
  });

  it('引数がなければ止める', async () => {
    for (const argumentList of [[], ['--documents-directory', 'documents'], ['--s3-prefix', 'docs']]) {
      const result = await run(argumentList, ENVIRONMENT);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^エラー: --documents-directory（公開するフォルダ。.*）と--s3-prefix（.*）を指定してください\n$/);
      assert.equal(result.stdout, '');
    }
  });

  it('必須の変数がなければ、変数の名前を出して止める', async () => {
    const result = await run(ARGUMENTS, { DOCS_PRESS_S3_BUCKET: 'docs-bucket', DOCS_PRESS_AWS_ACCESS_KEY_ID: '' });
    assert.equal(result.status, 1);
    assert.equal(
      result.stderr,
      'エラー: step の env に次の変数を設定してください（vars.* か secrets.* から渡す）: ' +
        'DOCS_PRESS_AWS_REGION, DOCS_PRESS_AWS_ACCESS_KEY_ID, DOCS_PRESS_AWS_SECRET_ACCESS_KEY\n',
    );
    assert.equal(result.stdout, '');
  });

  it('エラーのメッセージに、変数の値（認証情報）を出さない', async () => {
    const result = await run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_S3_BUCKET: '', DOCS_PRESS_AWS_ROLE_ARN: 'secret-role' });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, /secret-/);
  });

  it('DOCS_PRESS_GITHUB_TOKEN があれば、ステータスを書き込むためのトークンを git_service に加える。push では GITHUB_SHA', async () => {
    const result = await run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_GITHUB_TOKEN: 'secret-github-token' });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).git_service, {
      type: 'github',
      github: { repository: 'my-org/my-project', commit: '0123abcd', access_token: 'secret-github-token' },
    });
  });

  it('PR では、マージコミット（GITHUB_SHA）ではなく PR の先頭のコミットに書き込む', async (context) => {
    const directory = createTemporaryDirectory(context);
    writeFiles(directory, { 'event.json': JSON.stringify({ pull_request: { number: 12, head: { sha: '4567cdef' } } }) });
    for (const eventName of ['pull_request', 'pull_request_target']) {
      const result = await run(ARGUMENTS, {
        ...ENVIRONMENT,
        DOCS_PRESS_GITHUB_TOKEN: 'secret-github-token',
        GITHUB_REPOSITORY: 'my-org/my-project',
        GITHUB_EVENT_NAME: eventName,
        GITHUB_EVENT_PATH: join(directory, 'event.json'),
        GITHUB_SHA: 'merge-commit',
      });
      assert.equal(result.status, 0);
      assert.equal(JSON.parse(result.stdout).git_service.github.commit, '4567cdef');
    }
  });

  it('PR のイベントの JSON を読めなければ止める。トークンは出さない', async (context) => {
    const directory = createTemporaryDirectory(context);
    writeFiles(directory, { 'broken.json': '{', 'no-head.json': JSON.stringify({ pull_request: { head: {} } }) });
    for (const [file, message] of [
      ['missing.json', 'エラー: GITHUB_EVENT_PATH のイベントの JSON を読めませんでした\n'],
      ['broken.json', 'エラー: GITHUB_EVENT_PATH のイベントの JSON を読めませんでした\n'],
      ['no-head.json', 'エラー: GITHUB_EVENT_PATH のイベントの JSON に、PR の先頭のコミット（pull_request.head.sha）がありません\n'],
    ] as const) {
      const result = await run(ARGUMENTS, {
        ...ENVIRONMENT,
        DOCS_PRESS_GITHUB_TOKEN: 'secret-github-token',
        GITHUB_REPOSITORY: 'my-org/my-project',
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: join(directory, file),
      });
      assert.equal(result.status, 1);
      assert.equal(result.stderr, message);
      assert.equal(result.stdout, '');
    }
  });

  it('AWS_* の環境変数は読まない', async () => {
    const result = await run(ARGUMENTS, {
      ...ENVIRONMENT,
      AWS_ACCESS_KEY_ID: 'other-access-key-id',
      AWS_REGION: 'us-east-1',
      AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/other',
    });
    assert.equal(result.status, 0);
    assert.doesNotMatch(result.stdout, /other|us-east-1/);
  });
});

/**
 * 手元の環境変数（GitHub Actions の ACTIONS_* など）を引き継がず、PATH と environment だけで実行する
 *
 * @param argumentList スクリプトの引数
 * @param environment スクリプトに渡す環境変数
 */
async function run(
  argumentList: string[],
  environment: Record<string, string>,
): Promise<{
  status: number | null;
  stdout: string;
  stderr: string;
}>
{
  const child = spawn(process.execPath, [SCRIPT, ...argumentList], {
    env: { PATH: process.env['PATH'] ?? '', ...environment },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  const [status] = await once(child, 'close');
  return { status: typeof status === 'number' ? status : null, stdout, stderr };
}

/**
 * 中身だけを持つ JWT。ヘッダーと署名は使わないので、決まった文字列にする
 *
 * @param claims JWT の中身
 */
function fakeJwt(
  claims: Record<string, unknown>,
): string
{
  return `secret-header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.secret-signature`;
}

/**
 * listen した後の server.address() は、ポート番号を持つ AddressInfo になる
 *
 * @param address server.address() の値
 */
function addressInfo(
  address: string | AddressInfo | null,
): AddressInfo
{
  if (address === null || typeof address === 'string') {
    throw new Error('サーバーのポート番号が分かりません');
  }
  return address;
}
