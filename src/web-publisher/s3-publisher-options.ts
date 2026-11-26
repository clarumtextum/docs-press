// S3 の公開先の設定（options の web_publisher.s3）。
import * as z from 'zod';
import { nonEmptyString, optionalValue } from '../options/parse-options.ts';

/**
 * base_url にスキームがない場合に付ける
 */
const DEFAULT_URL_SCHEME = 'https://';
const URL_SCHEME_SEPARATOR = '://';

const MISSING_CREDENTIALS_MESSAGE = 'に、role_arn と web_identity_token、または access_key_id と secret_access_key を指定してください';

/**
 * options に書く認証情報。次のどちらかで認証する。role_arn があれば IAM（Identity and Access Management）ロールを使い、アクセスキーは使わない。
 * - IAM ロール：role_arn と web_identity_token（Bitbucket Pipelines や GitHub Actions の OIDC（OpenID Connect）のトークン）
 * - IAM ユーザー：access_key_id と secret_access_key
 * 使わない方式の項目は、書かなくても null でもよい。検証した後は、使う方式の項目だけを持つ形（roleCredentialsSchema か accessKeyCredentialsSchema）にする
 */
const s3CredentialsFieldsSchema = z.strictObject({
  role_arn: optionalValue(nonEmptyString()),
  web_identity_token: optionalValue(nonEmptyString()),
  access_key_id: optionalValue(nonEmptyString()),
  secret_access_key: optionalValue(nonEmptyString()),
});

/**
 * 検証した後の、IAM ロールで認証するときの認証情報
 */
const roleCredentialsSchema = z.strictObject({
  role_arn: nonEmptyString(),
  web_identity_token: nonEmptyString(),
});

/**
 * 検証した後の、IAM ユーザーのアクセスキーで認証するときの認証情報
 */
const accessKeyCredentialsSchema = z.strictObject({
  access_key_id: nonEmptyString(),
  secret_access_key: nonEmptyString(),
});

type RoleCredentials = z.infer<typeof roleCredentialsSchema>;
type AccessKeyCredentials = z.infer<typeof accessKeyCredentialsSchema>;

// 方式ごとの形の確かめは、.pipe(z.union(...)) ではなく selectCredentials の中で行う。
// pipe の先を union にすると、s3CredentialsFieldsSchema が見つけた未知の項目の誤りが消えてしまうため（zod 4.6.7）
const s3CredentialsOptionsSchema = s3CredentialsFieldsSchema.transform(selectCredentials);

export const s3PublisherOptionsSchema = z.strictObject({
  /**
   * 公開先のバケットの名前
   */
  bucket: nonEmptyString(),
  /**
   * 配置先のフォルダ。前後の「/」は取り除く。空文字列ならバケットのルート
   */
  prefix: optionalValue(z.string()).transform(normalizePrefix),
  /**
   * バケットのリージョン（例：ap-northeast-1）
   */
  region: nonEmptyString(),
  /**
   * 指定したときだけ、CloudFront の invalidation を作成する。なければ null
   */
  cloudfront_distribution_id: optionalValue(z.string()).transform(emptyToNull),
  /**
   * バケットのルートを閲覧するときの URL（例：https://d111111abcdef8.cloudfront.net）。指定したときだけ、公開したページの URL をログに出す。なければ null
   */
  base_url: optionalValue(z.string()).transform(normalizeBaseUrl),
  /**
   * 認証情報。IAM ロールか IAM ユーザーのアクセスキーのどちらか（項目は s3CredentialsFieldsSchema を参照）
   */
  credentials: s3CredentialsOptionsSchema,
});

export type S3PublisherOptions = z.infer<typeof s3PublisherOptionsSchema>;
/**
 * options の JSON に書く形（検証・変換の前）
 */
export type S3PublisherOptionsInput = z.input<typeof s3PublisherOptionsSchema>;

/**
 * 書かれた項目から、使う方式の認証情報を選ぶ。role_arn があれば IAM ロール、なければアクセスキー。
 * 使う方式の項目がそろっていなければ、検証の誤りにする
 *
 * @param fields options に書かれた認証情報の項目
 * @param context zod の検証の誤りを足すためのもの
 */
function selectCredentials(
  fields: z.infer<typeof s3CredentialsFieldsSchema>,
  context: z.RefinementCtx,
): RoleCredentials | AccessKeyCredentials
{
  const credentials =
    fields.role_arn === null
      ? accessKeyCredentialsSchema.safeParse({ access_key_id: fields.access_key_id, secret_access_key: fields.secret_access_key })
      : roleCredentialsSchema.safeParse({ role_arn: fields.role_arn, web_identity_token: fields.web_identity_token });
  if (credentials.success) {
    return credentials.data;
  }
  context.addIssue({ code: 'custom', message: MISSING_CREDENTIALS_MESSAGE });
  return z.NEVER;
}

/**
 * 「docs/」と「/docs」のどちらで書かれても、同じ場所に配置されるようにする
 *
 * @param value options の prefix。なければ null
 */
function normalizePrefix(
  value: string | null,
): string
{
  return (value ?? '').trim().replace(/^\/+|\/+$/g, '');
}

/**
 * 空文字列で定義された Repository variables も「指定なし」と同じに扱う
 *
 * @param value options の値。なければ null
 */
function emptyToNull(
  value: string | null,
): string | null
{
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * 末尾に「/」のない URL にそろえる。「d111111abcdef8.cloudfront.net」のようにドメインだけ書かれても URL として出せるよう、スキームを補う
 *
 * @param value options の base_url。なければ null
 */
function normalizeBaseUrl(
  value: string | null,
): string | null
{
  const baseUrl = emptyToNull(value)?.replace(/\/+$/, '');
  if (!baseUrl) {
    return null;
  }
  return baseUrl.includes(URL_SCHEME_SEPARATOR) ? baseUrl : `${DEFAULT_URL_SCHEME}${baseUrl}`;
}
