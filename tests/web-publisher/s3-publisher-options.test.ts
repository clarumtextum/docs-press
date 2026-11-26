import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOptions } from '../../src/options/parse-options.ts';
import { s3PublisherOptionsSchema } from '../../src/web-publisher/s3-publisher-options.ts';

const LOCATION = 'web_publisher.s3';

const ACCESS_KEY_CREDENTIALS = { access_key_id: 'access-key-id', secret_access_key: 'secret-access-key' };

describe('s3PublisherOptionsSchema', () => {
  it('prefix の前後の「/」と空白を取り除く。なければバケットのルート（空文字列）', () => {
    assert.equal(parse({ prefix: ' /docs/press/main/ ' }).prefix, 'docs/press/main');
    assert.equal(parse({ prefix: '/' }).prefix, '');
    assert.equal(parse({ prefix: null }).prefix, '');
    assert.equal(parse({}).prefix, '');
  });

  it('base_url は末尾の「/」を取り除き、スキームがなければ https:// を補う', () => {
    assert.equal(parse({ base_url: 'https://d111111abcdef8.cloudfront.net/' }).base_url, 'https://d111111abcdef8.cloudfront.net');
    assert.equal(parse({ base_url: 'd111111abcdef8.cloudfront.net' }).base_url, 'https://d111111abcdef8.cloudfront.net');
    assert.equal(parse({ base_url: 'http://localhost:4566' }).base_url, 'http://localhost:4566');
  });

  it('base_url と cloudfront_distribution_id は、空文字列なら指定なしと同じ', () => {
    const options = parse({ base_url: ' ', cloudfront_distribution_id: '' });
    assert.equal(options.base_url, null);
    assert.equal(options.cloudfront_distribution_id, null);
    assert.equal(parse({ cloudfront_distribution_id: ' E2QWRUHAPOMQZL ' }).cloudfront_distribution_id, 'E2QWRUHAPOMQZL');
  });

  it('認証は IAM ロール（role_arn と web_identity_token）か、アクセスキー（access_key_id と secret_access_key）', () => {
    assert.doesNotThrow(() => parse({ credentials: { role_arn: 'arn:aws:iam::123456789012:role/docs', web_identity_token: 'token' } }));
    assert.doesNotThrow(() => parse({ credentials: { ...ACCESS_KEY_CREDENTIALS, role_arn: null } }));
  });

  it('検証した後の認証情報は、使う方式の項目だけを持つ', () => {
    const role = { role_arn: 'arn:aws:iam::123456789012:role/docs', web_identity_token: 'token' };
    assert.deepEqual(parse({ credentials: { ...role, access_key_id: null } }).credentials, role);
    assert.deepEqual(parse({ credentials: { ...ACCESS_KEY_CREDENTIALS, web_identity_token: null } }).credentials, ACCESS_KEY_CREDENTIALS);
  });

  it('認証情報が足りなければ止める', () => {
    const message = 'options の web_publisher.s3.credentials に、role_arn と web_identity_token、または access_key_id と secret_access_key を指定してください';
    assert.throws(() => parse({ credentials: {} }), { name: 'DocsPressError', message });
    assert.throws(() => parse({ credentials: { access_key_id: 'access-key-id' } }), { message });
    // role_arn があればアクセスキーは使わないので、アクセスキーがあってもトークンがなければ止める
    assert.throws(() => parse({ credentials: { ...ACCESS_KEY_CREDENTIALS, role_arn: 'arn:aws:iam::123456789012:role/docs' } }), { message });
  });

  it('必須の項目と、未知の項目', () => {
    assert.throws(() => parseOptions(s3PublisherOptionsSchema, { credentials: ACCESS_KEY_CREDENTIALS }, LOCATION), {
      message: ['options の web_publisher.s3.bucket がありません', 'options の web_publisher.s3.region がありません'].join('\n'),
    });
    assert.throws(() => parse({ credentials: { ...ACCESS_KEY_CREDENTIALS, profile: 'default' } }), {
      message: 'options の web_publisher.s3.credentials.profile は未知の項目です（書き間違いがないか確認してください）',
    });
  });
});

/**
 * bucket・region・credentials を補って検証する
 *
 * @param options 検証する options（bucket・region・credentials は省いてよい）
 */
function parse(
  options: Record<string, unknown>,
)
{
  return parseOptions(
    s3PublisherOptionsSchema,
    { bucket: 'docs-bucket', region: 'ap-northeast-1', credentials: ACCESS_KEY_CREDENTIALS, ...options },
    LOCATION,
  );
}
