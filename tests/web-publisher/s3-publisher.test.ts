// AWS の SDK の通信は aws-sdk-client-mock で差し替える。クライアントのプロトタイプを差し替えるので、
// s3-publisher.ts の中で作られるクライアントも対象になる。
import assert from 'node:assert/strict';
import { devNull } from 'node:os';
import { afterEach, beforeEach, describe, it, type TestContext } from 'node:test';
import { CloudFrontClient, CreateInvalidationCommand, type Invalidation } from '@aws-sdk/client-cloudfront';
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { AssumeRoleWithWebIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { mockClient } from 'aws-sdk-client-mock';
import { createS3Publisher } from '../../src/web-publisher/s3-publisher.ts';
import { captureLogs } from '../helpers/capture-logs.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

const s3Mock = mockClient(S3Client);
const cloudFrontMock = mockClient(CloudFrontClient);
const stsMock = mockClient(STSClient);

const ROLE_ARN = 'arn:aws:iam::123456789012:role/docs-press';

const OPTIONS = {
  bucket: 'docs-bucket',
  prefix: 'docs/press/main',
  region: 'ap-northeast-1',
  credentials: { access_key_id: 'access-key-id', secret_access_key: 'secret-access-key' },
};

const ARTIFACT_FILES = {
  'index.html': '<html></html>',
  'api/order.html': '<html></html>',
  'assets/app.abc123.js': '',
  'assets/style.abc123.css': '',
  'hashmap.json': '{}',
  'img/system.svg': '<svg/>',
  'img/photo.PNG': '',
  'documents/readme.md': '# README',
  'data.unknown-extension': '',
};

describe('createS3Publisher', () => {
  beforeEach(() => {
    s3Mock.reset();
    cloudFrontMock.reset();
    stsMock.reset();
    s3Mock.on(ListObjectsV2Command).resolves({ Contents: [] });
    s3Mock.on(DeleteObjectsCommand).resolves({});
    cloudFrontMock.on(CreateInvalidationCommand).resolves({ Invalidation: invalidation() });
  });

  afterEach(() => {
    delete process.env['AWS_PROFILE'];
  });

  it('base は prefix の下（prefix がなければルート）', () => {
    assert.equal(createS3Publisher(OPTIONS).base, '/docs/press/main/');
    assert.equal(createS3Publisher({ ...OPTIONS, prefix: '' }).base, '/');
  });

  it('options の形が誤っていれば、ビルドの前（作るとき）に止める', () => {
    assert.throws(() => createS3Publisher({ ...OPTIONS, bucket: '' }), {
      name: 'DocsPressError',
      message: 'options の web_publisher.s3.bucket が空です',
    });
  });

  it('全ファイルを prefix の下にアップロードする。assets/ の下を先にする', async (context) => {
    const artifact = createArtifact(context);
    await createS3Publisher(OPTIONS).publish(artifact);

    const keys = s3Mock.commandCalls(PutObjectCommand).map((call) => call.args[0].input.Key);
    assert.deepEqual(keys.slice(0, 2).toSorted(), ['docs/press/main/assets/app.abc123.js', 'docs/press/main/assets/style.abc123.css']);
    assert.deepEqual(keys.slice(2).toSorted(), [
      'docs/press/main/api/order.html',
      'docs/press/main/data.unknown-extension',
      'docs/press/main/documents/readme.md',
      'docs/press/main/hashmap.json',
      'docs/press/main/img/photo.PNG',
      'docs/press/main/img/system.svg',
      'docs/press/main/index.html',
    ]);
    assert.ok(s3Mock.commandCalls(PutObjectCommand).every((call) => call.args[0].input.Bucket === 'docs-bucket'));
  });

  it('Content-Type（テキストには charset=utf-8）と Cache-Control（assets/ だけ長くキャッシュする）', async (context) => {
    const artifact = createArtifact(context);
    await createS3Publisher(OPTIONS).publish(artifact);

    const headers = Object.fromEntries(
      s3Mock.commandCalls(PutObjectCommand).map(({ args: [{ input }] }) => [input.Key, [input.ContentType, input.CacheControl]]),
    );
    assert.deepEqual(headers, {
      'docs/press/main/index.html': ['text/html; charset=utf-8', 'no-cache'],
      'docs/press/main/api/order.html': ['text/html; charset=utf-8', 'no-cache'],
      'docs/press/main/assets/app.abc123.js': ['text/javascript; charset=utf-8', 'max-age=31536000, immutable'],
      'docs/press/main/assets/style.abc123.css': ['text/css; charset=utf-8', 'max-age=31536000, immutable'],
      'docs/press/main/hashmap.json': ['application/json; charset=utf-8', 'no-cache'],
      'docs/press/main/img/system.svg': ['image/svg+xml', 'no-cache'],
      'docs/press/main/img/photo.PNG': ['image/png', 'no-cache'],
      'docs/press/main/documents/readme.md': ['text/markdown; charset=utf-8', 'no-cache'],
      'docs/press/main/data.unknown-extension': ['application/octet-stream', 'no-cache'],
    });
  });

  it('prefix の下にあって、今回アップロードしなかったオブジェクトを削除する', async (context) => {
    const artifact = createArtifact(context);
    s3Mock
      .on(ListObjectsV2Command)
      .resolvesOnce({
        Contents: [{ Key: 'docs/press/main/index.html' }, { Key: 'docs/press/main/old.html' }],
        IsTruncated: true,
        NextContinuationToken: 'next',
      })
      .resolvesOnce({ Contents: [{ Key: 'docs/press/main/assets/old.js' }, { Key: 'docs/press/main-old/index.html' }] });
    const logs = captureLogs(context);
    await createS3Publisher(OPTIONS).publish(artifact);

    // 「docs/press/main-old/」を含めないよう、末尾に「/」を付けて一覧を取る
    assert.equal(s3Mock.commandCalls(ListObjectsV2Command)[0]?.args[0].input.Prefix, 'docs/press/main/');
    const deletes = s3Mock.commandCalls(DeleteObjectsCommand).map((call) => call.args[0].input);
    assert.deepEqual(deletes, [
      {
        Bucket: 'docs-bucket',
        Delete: { Objects: [{ Key: 'docs/press/main/old.html' }, { Key: 'docs/press/main/assets/old.js' }], Quiet: true },
      },
    ]);
    assert.ok(logs.includes('[docs-press] アップロードしました: s3://docs-bucket/docs/press/main（9 件、削除 2 件）'));
  });

  it('削除は 1000 件ずつに分ける', async (context) => {
    const artifact = createArtifact(context);
    const staleKeys = Array.from({ length: 1001 }, (_, index) => `docs/press/main/old-${index}.html`);
    s3Mock.on(ListObjectsV2Command).resolves({ Contents: staleKeys.map((key) => ({ Key: key })) });
    captureLogs(context);
    await createS3Publisher(OPTIONS).publish(artifact);

    const batchSizes = s3Mock.commandCalls(DeleteObjectsCommand).map((call) => call.args[0].input.Delete?.Objects?.length);
    assert.deepEqual(batchSizes, [1000, 1]);
  });

  it('削除に失敗したオブジェクトがあれば止める', async (context) => {
    const artifact = createArtifact(context);
    s3Mock.on(ListObjectsV2Command).resolves({ Contents: [{ Key: 'docs/press/main/old.html' }] });
    s3Mock.on(DeleteObjectsCommand).resolves({ Errors: [{ Key: 'docs/press/main/old.html', Code: 'AccessDenied' }] });
    captureLogs(context);
    await assert.rejects(createS3Publisher(OPTIONS).publish(artifact), {
      name: 'DocsPressError',
      message: '古いファイルを削除できませんでした: docs/press/main/old.html',
    });
  });

  it('prefix がなければ、バケットのルートに置き、ルート全体を対象にする', async (context) => {
    const artifact = createArtifact(context);
    captureLogs(context);
    await createS3Publisher({ ...OPTIONS, prefix: '', cloudfront_distribution_id: 'E2QWRUHAPOMQZL' }).publish(artifact);

    assert.ok(s3Mock.commandCalls(PutObjectCommand).some((call) => call.args[0].input.Key === 'index.html'));
    assert.equal(s3Mock.commandCalls(ListObjectsV2Command)[0]?.args[0].input.Prefix, '');
    assert.deepEqual(cloudFrontMock.commandCalls(CreateInvalidationCommand)[0]?.args[0].input.InvalidationBatch?.Paths, {
      Quantity: 1,
      Items: ['/*'],
    });
  });

  it('cloudfront_distribution_id があるときだけ、prefix の下の invalidation を作成する', async (context) => {
    const artifact = createArtifact(context);
    const logs = captureLogs(context);
    await createS3Publisher(OPTIONS).publish(artifact);
    assert.equal(cloudFrontMock.commandCalls(CreateInvalidationCommand).length, 0);

    await createS3Publisher({ ...OPTIONS, cloudfront_distribution_id: 'E2QWRUHAPOMQZL' }).publish(artifact);
    const [call] = cloudFrontMock.commandCalls(CreateInvalidationCommand);
    assert.equal(call?.args[0].input.DistributionId, 'E2QWRUHAPOMQZL');
    assert.deepEqual(call?.args[0].input.InvalidationBatch?.Paths, { Quantity: 1, Items: ['/docs/press/main/*'] });
    assert.match(call?.args[0].input.InvalidationBatch?.CallerReference ?? '', /^docs-press-\d+$/);
    assert.ok(logs.includes('[docs-press] CloudFront の invalidation を作成しました: I2J0I21PCUYOIK（完了は待ちません）'));
  });

  it('base_url があれば、公開したページの URL を返す。なければ null', async (context) => {
    const artifact = createArtifact(context);
    const logs = captureLogs(context);
    assert.equal(await createS3Publisher(OPTIONS).publish(artifact), null);
    const url = await createS3Publisher({ ...OPTIONS, base_url: 'd111111abcdef8.cloudfront.net/' }).publish(artifact);
    assert.equal(url, 'https://d111111abcdef8.cloudfront.net/docs/press/main/index.html');
    assert.ok(logs.includes(`[docs-press] 公開先: ${url}`));
    assert.equal(
      await createS3Publisher({ ...OPTIONS, prefix: '', base_url: 'https://docs.example.com' }).publish(artifact),
      'https://docs.example.com/index.html',
    );
  });

  it('アクセスキーで認証する（STS は使わない）', async (context) => {
    const artifact = createArtifact(context);
    const logs = captureLogs(context);
    await createS3Publisher(OPTIONS).publish(artifact);
    assert.equal(stsMock.commandCalls(AssumeRoleWithWebIdentityCommand).length, 0);
    assert.ok(logs.includes('[docs-press] 認証: IAM ユーザーのアクセスキーを使います'));
    assert.ok(logs.every((log) => !log.includes('access-key-id') && !log.includes('secret-access-key')));
  });

  it('role_arn があれば、OIDC のトークンで IAM ロールを引き受ける', async (context) => {
    const artifact = createArtifact(context);
    stsMock.on(AssumeRoleWithWebIdentityCommand).resolves({
      Credentials: { AccessKeyId: 'temporary-id', SecretAccessKey: 'temporary-secret', SessionToken: 'temporary-token', Expiration: new Date() },
    });
    const logs = captureLogs(context);
    await createS3Publisher({ ...OPTIONS, credentials: { role_arn: ROLE_ARN, web_identity_token: 'oidc-token' } }).publish(artifact);

    assert.deepEqual(stsMock.commandCalls(AssumeRoleWithWebIdentityCommand)[0]?.args[0].input, {
      RoleArn: ROLE_ARN,
      RoleSessionName: 'docs-press',
      WebIdentityToken: 'oidc-token',
    });
    assert.ok(logs.includes(`[docs-press] 認証: IAM ロール（${ROLE_ARN}）を引き受けました`));
    assert.ok(s3Mock.commandCalls(PutObjectCommand).length > 0);
  });

  it('IAM ロールの一時的な認証情報が返されなければ止める', async (context) => {
    const artifact = createArtifact(context);
    stsMock.on(AssumeRoleWithWebIdentityCommand).resolves({});
    await assert.rejects(
      createS3Publisher({ ...OPTIONS, credentials: { role_arn: ROLE_ARN, web_identity_token: 'oidc-token' } }).publish(artifact),
      { name: 'DocsPressError', message: 'IAM ロールを引き受けましたが、一時的な認証情報が返されませんでした' },
    );
    assert.equal(s3Mock.commandCalls(PutObjectCommand).length, 0);
  });

  it('SDK のエラーは DocsPressError にする', async (context) => {
    const artifact = createArtifact(context);
    const error = Object.assign(new Error('Access Denied'), { name: 'AccessDenied' });
    s3Mock.on(PutObjectCommand).rejects(error);
    captureLogs(context);
    await assert.rejects(createS3Publisher(OPTIONS).publish(artifact), {
      name: 'DocsPressError',
      message: 'S3 への公開に失敗しました: AccessDenied: Access Denied',
    });
    // アップロードに失敗したら、古いファイルは削除しない
    assert.equal(s3Mock.commandCalls(DeleteObjectsCommand).length, 0);
  });

  it('公開の間だけ AWS_* の環境変数を外し、設定ファイルを空のファイルにする。終わったら元に戻す', async (context) => {
    const artifact = createArtifact(context);
    process.env['AWS_PROFILE'] = 'other-project';
    const original = { config: process.env['AWS_CONFIG_FILE'], credentials: process.env['AWS_SHARED_CREDENTIALS_FILE'] };
    const during: (string | undefined)[][] = [];
    s3Mock.on(PutObjectCommand).callsFake(() => {
      during.push([process.env['AWS_PROFILE'], process.env['AWS_CONFIG_FILE'], process.env['AWS_SHARED_CREDENTIALS_FILE']]);
      return {};
    });
    captureLogs(context);
    await createS3Publisher(OPTIONS).publish(artifact);

    assert.ok(during.length > 0);
    for (const values of during) {
      assert.deepEqual(values, [undefined, devNull, devNull]);
    }
    assert.equal(process.env['AWS_PROFILE'], 'other-project');
    assert.equal(process.env['AWS_CONFIG_FILE'], original.config);
    assert.equal(process.env['AWS_SHARED_CREDENTIALS_FILE'], original.credentials);
  });

  it('失敗しても、環境変数は元に戻す', async (context) => {
    const artifact = createArtifact(context);
    process.env['AWS_PROFILE'] = 'other-project';
    s3Mock.on(PutObjectCommand).rejects(new Error('failed'));
    captureLogs(context);
    await assert.rejects(createS3Publisher(OPTIONS).publish(artifact));
    assert.equal(process.env['AWS_PROFILE'], 'other-project');
  });
});

/**
 * ビルドの出力の代わりのフォルダを作る
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 */
function createArtifact(
  context: TestContext,
): string
{
  const artifact = createTemporaryDirectory(context);
  writeFiles(artifact, ARTIFACT_FILES);
  return artifact;
}

/**
 * CreateInvalidationCommand の応答の Invalidation。s3-publisher.ts が使うのは Id だけ
 */
function invalidation(): Invalidation {
  return {
    Id: 'I2J0I21PCUYOIK',
    Status: 'InProgress',
    CreateTime: new Date(),
    InvalidationBatch: { Paths: { Quantity: 1, Items: ['/*'] }, CallerReference: 'docs-press' },
  };
}
