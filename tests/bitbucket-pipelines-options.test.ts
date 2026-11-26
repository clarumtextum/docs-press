// bitbucket-pipelines-options.ts は、引数と環境変数を読んで標準出力に出すスクリプトなので、別のプロセスとして実行して確かめる。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { APP_DIRECTORY } from '../src/work-directory/work-directories.ts';

const SCRIPT = join(APP_DIRECTORY, 'bitbucket-pipelines-options.ts');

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
  BITBUCKET_REPO_FULL_NAME: 'my-workspace/my-repository',
  BITBUCKET_COMMIT: '0123abcd',
};

describe('bitbucket-pipelines-options.ts', () => {
  it('アクセスキーで認証する options を出す', () => {
    const result = run(ARGUMENTS, {
      ...ENVIRONMENT,
      DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID: 'E2QWRUHAPOMQZL',
      DOCS_PRESS_BASE_URL: 'https://d111111abcdef8.cloudfront.net',
    });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout), {
      documents_directory: 'documents',
      git_service: { type: 'bitbucket', bitbucket: { repository: 'my-workspace/my-repository', commit: '0123abcd', access_token: null } },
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

  it('値のない項目は null にする。空文字列の変数は未設定と同じ', () => {
    const result = run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_BASE_URL: '', DOCS_PRESS_BITBUCKET_ACCESS_TOKEN: '' });
    assert.equal(result.status, 0);
    const options = JSON.parse(result.stdout);
    assert.equal(options.web_publisher.s3.base_url, null);
    assert.equal(options.web_publisher.s3.cloudfront_distribution_id, null);
    assert.equal(options.git_service.bitbucket.access_token, null);
  });

  it('--s3-prefix は空文字列でもよい（バケットのルート）', () => {
    const result = run(['--documents-directory', 'documents', '--s3-prefix', ''], ENVIRONMENT);
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).web_publisher.s3.prefix, '');
  });

  it('DOCS_PRESS_AWS_ROLE_ARN があれば IAM ロールで認証し、アクセスキーは出さない', () => {
    const result = run(ARGUMENTS, {
      ...ENVIRONMENT,
      DOCS_PRESS_AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/docs-press',
      BITBUCKET_STEP_OIDC_TOKEN: 'secret-oidc-token',
    });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).web_publisher.s3.credentials, {
      role_arn: 'arn:aws:iam::123456789012:role/docs-press',
      web_identity_token: 'secret-oidc-token',
    });
  });

  it('DOCS_PRESS_BITBUCKET_ACCESS_TOKEN があれば、ビルドステータスに書き込むためのトークンを git_service に加える', () => {
    const result = run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_BITBUCKET_ACCESS_TOKEN: 'secret-bitbucket-token' });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).git_service, {
      type: 'bitbucket',
      bitbucket: { repository: 'my-workspace/my-repository', commit: '0123abcd', access_token: 'secret-bitbucket-token' },
    });
  });

  it('引数がなければ止める', () => {
    for (const argumentList of [[], ['--documents-directory', 'documents'], ['--s3-prefix', 'docs']]) {
      const result = run(argumentList, ENVIRONMENT);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^エラー: --documents-directory（公開するフォルダ。.*）と--s3-prefix（.*）を指定してください\n$/);
      assert.equal(result.stdout, '');
    }
  });

  it('必須の変数がなければ、変数の名前を出して止める', () => {
    const result = run(ARGUMENTS, { DOCS_PRESS_S3_BUCKET: 'docs-bucket', DOCS_PRESS_AWS_ACCESS_KEY_ID: '' });
    assert.equal(result.status, 1);
    assert.equal(
      result.stderr,
      'エラー: Repository variables に次の変数を設定してください: DOCS_PRESS_AWS_REGION, DOCS_PRESS_AWS_ACCESS_KEY_ID, DOCS_PRESS_AWS_SECRET_ACCESS_KEY\n',
    );
    assert.equal(result.stdout, '');
  });

  it('IAM ロールを使うのに OIDC のトークンがなければ（step に oidc: true がない）止める', () => {
    const result = run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_AWS_ROLE_ARN: 'arn:aws:iam::123456789012:role/docs-press' });
    assert.equal(result.status, 1);
    assert.equal(
      result.stderr,
      'エラー: DOCS_PRESS_AWS_ROLE_ARN を使うには、step に oidc: true を指定してください（BITBUCKET_STEP_OIDC_TOKEN がありません）\n',
    );
  });

  it('エラーのメッセージに、変数の値（認証情報）を出さない', () => {
    const result = run(ARGUMENTS, { ...ENVIRONMENT, DOCS_PRESS_S3_BUCKET: '', DOCS_PRESS_AWS_ROLE_ARN: 'secret-role' });
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, /secret/);
  });

  it('AWS_* の環境変数は読まない', () => {
    const result = run(ARGUMENTS, {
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
 * 手元の環境変数（Pipelines の BITBUCKET_* など）を引き継がず、PATH と environment だけで実行する
 *
 * @param argumentList スクリプトの引数
 * @param environment スクリプトに渡す環境変数
 */
function run(
  argumentList: string[],
  environment: Record<string, string>,
): {
  status: number | null;
  stdout: string;
  stderr: string;
}
{
  const result = spawnSync(process.execPath, [SCRIPT, ...argumentList], {
    env: { PATH: process.env['PATH'] ?? '', ...environment },
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
