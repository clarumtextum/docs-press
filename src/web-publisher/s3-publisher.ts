// ビルドの出力を s3://<bucket>/<prefix>/ に配置し、CloudFront のキャッシュを無効化する公開先。
// 設定はすべて options の web_publisher.s3 から受け取り、AWS_* の環境変数や ~/.aws/ の設定ファイルは使わない。
import { readFile, readdir } from 'node:fs/promises';
import { devNull } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { CloudFrontClient, CreateInvalidationCommand } from '@aws-sdk/client-cloudfront';
import { DeleteObjectsCommand, PutObjectCommand, S3Client, paginateListObjectsV2 } from '@aws-sdk/client-s3';
import { AssumeRoleWithWebIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import mime from 'mime';
import pLimit from 'p-limit';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { logInfo } from '../log/log.ts';
import { parseOptions } from '../options/parse-options.ts';
import { type S3PublisherOptions, s3PublisherOptionsSchema } from './s3-publisher-options.ts';
import type { WebPublisher } from './web-publisher.ts';

const LOCATION = 'web_publisher.s3';

/**
 * IAM ロールを引き受けるときのセッション名（CloudTrail に記録され、誰の操作かを見分けるのに使う）
 */
const ROLE_SESSION_NAME = 'docs-press';

/**
 * VitePress がファイル名に内容のハッシュを付けて出力するフォルダ。内容が変われば URL も変わるので、長くキャッシュする
 */
const ASSETS_PREFIX = 'assets/';
const CACHE_CONTROL_ASSETS = 'max-age=31536000, immutable';
/**
 * HTML、md、画像など。md を書き換えたらすぐに反映されるようにする
 */
const CACHE_CONTROL_DEFAULT = 'no-cache';

const CONTENT_TYPE_DEFAULT = 'application/octet-stream';
/**
 * 日本語が文字化けしないよう、テキストのファイルに charset=utf-8 を付ける。よく使う拡張子は、ライブラリの版による違いが出ないように固定する
 */
const CONTENT_TYPE_OVERRIDES: Record<string, string> = {
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/**
 * AWS の SDK（Software Development Kit）を使っている間だけ、プロセスの環境変数から外す接頭辞
 */
const ISOLATED_ENVIRONMENT_PREFIXES = ['AWS_'];
/**
 * SDK が読む設定ファイルの場所を指す環境変数。外したあとに空のファイル（/dev/null）を指させる
 */
const CONFIG_FILE_VARIABLES = [
  'AWS_CONFIG_FILE',
  'AWS_SHARED_CREDENTIALS_FILE',
];

/**
 * 同時にアップロードするファイルの数。1 件ずつ送ると、1 件ごとの通信の待ち時間が積み重なって遅くなるため
 */
const UPLOAD_CONCURRENCY = 16;

/**
 * DeleteObjects で一度に削除できる最大数（S3 の制限）
 */
const DELETE_BATCH_SIZE = 1000;

interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

/**
 * S3 のバケットに公開する公開先を作る。
 *
 * @param options options の web_publisher.s3
 * @throws DocsPressError options の形が誤っている場合
 */
export function createS3Publisher(
  options: unknown,
): WebPublisher
{
  // 設定の誤りを、時間のかかるビルドの前に知らせる
  const s3Options = parseOptions(s3PublisherOptionsSchema, options ?? {}, LOCATION);
  return {
    base: s3Options.prefix ? `/${s3Options.prefix}/` : '/',
    /**
     * ビルドの出力を S3 のバケットに公開する。
     *
     * @param artifactDirectory ビルドの出力のフォルダのパス
     */
    async publish(
      artifactDirectory: string,
    ): Promise<string | null>
    {
      return publishToS3(s3Options, artifactDirectory);
    },
  };
}

/**
 * アップロード → 古いファイルの削除 → invalidation の順に実行する。
 * 先に削除すると、アップロードが終わるまでの間に閲覧者がページを開けなくなるため。
 *
 * @param options options の web_publisher.s3
 * @param artifactDirectory ビルドの出力のフォルダのパス
 * @returns 公開したページの URL。base_url がなければ null
 *
 * @throws DocsPressError S3 や CloudFront の操作に失敗した場合
 */
async function publishToS3(
  options: S3PublisherOptions,
  artifactDirectory: string,
): Promise<string | null>
{
  const restoreEnvironment = isolateAwsEnvironment();
  try {
    const credentials = await resolveCredentials(options);
    logInfo(`認証: ${authenticationDescription(options)}`);
    const s3 = new S3Client({ ...clientConfiguration(options), credentials });
    const uploadedKeys = await uploadFiles(s3, options, artifactDirectory);
    const deletedCount = await deleteStaleObjects(s3, options, uploadedKeys);
    logInfo(`アップロードしました: s3://${options.bucket}/${options.prefix}（${uploadedKeys.size} 件、削除 ${deletedCount} 件）`);
    if (options.cloudfront_distribution_id !== null) {
      const cloudFront = new CloudFrontClient({ ...clientConfiguration(options), credentials });
      const invalidationId = await createInvalidation(cloudFront, options.cloudfront_distribution_id, options.prefix);
      logInfo(`CloudFront の invalidation を作成しました: ${invalidationId}（完了は待ちません）`);
    }
  } catch (error) {
    if (error instanceof DocsPressError) {
      throw error;
    }
    // SDK のエラーには、認証情報の値は含まれない
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    throw new DocsPressError(`S3 への公開に失敗しました: ${message}`, { cause: error });
  } finally {
    restoreEnvironment();
  }
  if (options.base_url === null) {
    return null;
  }
  const url = publishedUrl(options.base_url, options.prefix);
  logInfo(`公開先: ${url}`);
  return url;
}

/**
 * AWS_* の環境変数を外し、設定ファイルの場所を空のファイルにする。戻り値の関数で元に戻す。
 *
 * SDK は、認証情報のほかにも、接続先（AWS_ENDPOINT_URL）、プロファイル（AWS_PROFILE）、リトライ（AWS_MAX_ATTEMPTS）など
 * 多くの環境変数と、~/.aws/ の設定ファイルを、クライアントの作成時や通信時にあちこちで読む。引数で値を渡すだけでは、
 * そのすべてを止められないので、プロセスの環境変数から一時的に取り除く。
 * docs-press の build は 1 回の公開だけを行うプロセスなので、環境変数を一時的に変えても、ほかの処理に影響しない。
 * HTTP_PROXY などのネットワーク全般の設定は、AWS に限らない実行環境の設定なので外さない。
 */
function isolateAwsEnvironment(): () => void {
  const saved = Object.entries(process.env).filter(([name]) => isIsolatedVariable(name));
  for (const [name] of saved) {
    delete process.env[name];
  }
  for (const name of CONFIG_FILE_VARIABLES) {
    process.env[name] = devNull;
  }
  return () => {
    for (const name of Object.keys(process.env).filter(isIsolatedVariable)) {
      delete process.env[name];
    }
    Object.assign(process.env, Object.fromEntries(saved));
  };
}

/**
 * AWS の SDK が読む環境変数（外して実行するもの）かを確かめる。
 *
 * @param name 環境変数の名前
 */
function isIsolatedVariable(
  name: string,
): boolean
{
  return ISOLATED_ENVIRONMENT_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * S3、CloudFront、STS（Security Token Service）のクライアントに共通の設定。
 * 環境変数と設定ファイルは isolateAwsEnvironment で外しているが、接続先が変わると認証情報が別のサーバーに送られてしまうため、
 * 念のためここでも、設定された接続先を使わないようにする。
 *
 * @param options options の web_publisher.s3
 */
function clientConfiguration(
  options: S3PublisherOptions,
)
{
  return { region: options.region, ignoreConfiguredEndpointUrls: true };
}

/**
 * role_arn があれば、OIDC のトークンで IAM ロールを引き受けて一時的な認証情報を得る。なければアクセスキーを使う。
 *
 * AssumeRoleWithWebIdentity は署名のいらない API なので、SDK は STS のクライアントの認証情報を探しに行かない。
 * 一時的な認証情報の有効期間は、ロールの既定（1 時間）にする。1 回の公開には十分なため。
 *
 * @param options options の web_publisher.s3
 */
async function resolveCredentials(
  options: S3PublisherOptions,
): Promise<AwsCredentials>
{
  const { credentials } = options;
  if (!('role_arn' in credentials)) {
    return { accessKeyId: credentials.access_key_id, secretAccessKey: credentials.secret_access_key };
  }
  const sts = new STSClient(clientConfiguration(options));
  const response = await sts.send(
    new AssumeRoleWithWebIdentityCommand({
      RoleArn: credentials.role_arn,
      RoleSessionName: ROLE_SESSION_NAME,
      WebIdentityToken: credentials.web_identity_token,
    }),
  );
  const temporary = response.Credentials;
  if (!temporary?.AccessKeyId || !temporary.SecretAccessKey || !temporary.SessionToken) {
    throw new DocsPressError('IAM ロールを引き受けましたが、一時的な認証情報が返されませんでした');
  }
  return { accessKeyId: temporary.AccessKeyId, secretAccessKey: temporary.SecretAccessKey, sessionToken: temporary.SessionToken };
}

/**
 * どの方式で認証したかを、ログに出すための文にする。ロールの ARN（Amazon Resource Name）は秘密の値ではないので表示する。
 * アクセスキー ID は表示しない（Secured の変数なので、Bitbucket のログでは伏せ字になるため）。
 *
 * @param options options の web_publisher.s3
 */
function authenticationDescription(
  options: S3PublisherOptions,
): string
{
  if ('role_arn' in options.credentials) {
    return `IAM ロール（${options.credentials.role_arn}）を引き受けました`;
  }
  return 'IAM ユーザーのアクセスキーを使います';
}

/**
 * ビルドの出力の全ファイルをアップロードし、アップロードしたキーを返す。
 *
 * assets/ の下を先に、そのほか（HTML など）を後にアップロードする。HTML が、まだアップロードされていない
 * JS や CSS を指す時間をなるべく短くするため。どちらも UPLOAD_CONCURRENCY 件ずつ同時にアップロードする。
 *
 * 1 件でも失敗したら、まだ始まっていないアップロードは捨てる。Promise.all は最初の失敗ですぐに失敗を返すが、
 * p-limit の順番待ちに残ったものは動き続け、すべて終わるまでプロセスが終了しないため。
 * SDK は一時的な通信の失敗を自分で再試行するので、それでも失敗するのは権限の不足などで、残りも同じ理由で失敗する。
 * すでに始まっているもの（最大 UPLOAD_CONCURRENCY 件）は止めない（それらが終わると、プロセスが終了する）。
 *
 * @param s3 S3 のクライアント
 * @param options options の web_publisher.s3
 * @param artifactDirectory ビルドの出力のフォルダのパス
 * @returns アップロードしたオブジェクトのキー
 */
async function uploadFiles(
  s3: S3Client,
  options: S3PublisherOptions,
  artifactDirectory: string,
): Promise<Set<string>>
{
  const relativePaths = (await listFiles(artifactDirectory)).sort();
  const assetPaths = relativePaths.filter((relativePath) => relativePath.startsWith(ASSETS_PREFIX));
  const otherPaths = relativePaths.filter((relativePath) => !relativePath.startsWith(ASSETS_PREFIX));
  const limit = pLimit(UPLOAD_CONCURRENCY);
  try {
    const assetKeys = await Promise.all(assetPaths.map((path) => limit(() => uploadFile(s3, options, artifactDirectory, path))));
    const otherKeys = await Promise.all(otherPaths.map((path) => limit(() => uploadFile(s3, options, artifactDirectory, path))));
    return new Set([...assetKeys, ...otherKeys]);
  } catch (error) {
    limit.clearQueue();
    throw error;
  }
}

/**
 * 1 つのファイルを S3 にアップロードする。
 *
 * @param s3 S3 のクライアント
 * @param options options の web_publisher.s3
 * @param artifactDirectory ビルドの出力のフォルダのパス
 * @param relativePath 出力のフォルダからの相対パス（区切りは「/」）
 * @returns アップロードしたオブジェクトのキー
 */
async function uploadFile(
  s3: S3Client,
  options: S3PublisherOptions,
  artifactDirectory: string,
  relativePath: string,
): Promise<string>
{
  const key = objectKey(options.prefix, relativePath);
  await s3.send(
    new PutObjectCommand({
      Bucket: options.bucket,
      Key: key,
      Body: await readFile(join(artifactDirectory, relativePath)),
      ContentType: contentType(relativePath),
      CacheControl: relativePath.startsWith(ASSETS_PREFIX) ? CACHE_CONTROL_ASSETS : CACHE_CONTROL_DEFAULT,
    }),
  );
  return key;
}

/**
 * prefix の下にあって、今回アップロードしなかったオブジェクトを削除し、削除した数を返す。
 *
 * 一覧の取得は prefix の末尾に「/」を付けて行う。prefix が「docs」のときに「docs-old/」のオブジェクトまで消さないようにするため。
 * prefix の外は絶対に削除しない。
 *
 * @param s3 S3 のクライアント
 * @param options options の web_publisher.s3
 * @param uploadedKeys 今回アップロードしたオブジェクトのキー
 */
async function deleteStaleObjects(
  s3: S3Client,
  options: S3PublisherOptions,
  uploadedKeys: Set<string>,
): Promise<number>
{
  const listPrefix = options.prefix ? `${options.prefix}/` : '';
  const staleKeys: string[] = [];
  for await (const page of paginateListObjectsV2({ client: s3 }, { Bucket: options.bucket, Prefix: listPrefix })) {
    for (const object of page.Contents ?? []) {
      const key = object.Key ?? null;
      if (key !== null && key.startsWith(listPrefix) && !uploadedKeys.has(key)) {
        staleKeys.push(key);
      }
    }
  }
  for (let start = 0; start < staleKeys.length; start += DELETE_BATCH_SIZE) {
    const batch = staleKeys.slice(start, start + DELETE_BATCH_SIZE);
    const response = await s3.send(
      new DeleteObjectsCommand({
        Bucket: options.bucket,
        Delete: { Objects: batch.map((key) => ({ Key: key })), Quiet: true },
      }),
    );
    if (response.Errors?.length) {
      const failedKeys = response.Errors.slice(0, 5).map((error) => error.Key).join(', ');
      throw new DocsPressError(`古いファイルを削除できませんでした: ${failedKeys}`);
    }
  }
  return staleKeys.length;
}

/**
 * prefix の下のキャッシュを無効化する invalidation を作成し、その ID を返す。
 * 完了は待たない。数分かかることがあり、その間 Pipelines の実行時間を使い続けるため。
 * CallerReference は、同じ値で再実行すると同じ invalidation と見なされるので、時刻から作る。
 *
 * @param cloudFront CloudFront のクライアント
 * @param distributionId CloudFront のディストリビューションの ID
 * @param prefix バケットの中の配置先のフォルダ。空文字列ならバケットのルート
 */
async function createInvalidation(
  cloudFront: CloudFrontClient,
  distributionId: string,
  prefix: string,
): Promise<string>
{
  const response = await cloudFront.send(
    new CreateInvalidationCommand({
      DistributionId: distributionId,
      InvalidationBatch: {
        Paths: { Quantity: 1, Items: [prefix ? `/${prefix}/*` : '/*'] },
        CallerReference: `docs-press-${Date.now()}`,
      },
    }),
  );
  return response.Invalidation?.Id ?? '（ID なし）';
}

/**
 * ビルドの出力のファイルを、出力のフォルダからの相対パス（区切りは「/」）で列挙する
 *
 * @param artifactDirectory ビルドの出力のフォルダのパス
 */
async function listFiles(
  artifactDirectory: string,
): Promise<string[]>
{
  const entries = await readdir(artifactDirectory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(artifactDirectory, join(entry.parentPath, entry.name)).split(sep).join('/'));
}

/**
 * 出力のフォルダからの相対パス（区切りは「/」）を、バケットの中のキーにする
 *
 * @param prefix バケットの中の配置先のフォルダ。空文字列ならバケットのルート
 * @param relativePath 出力のフォルダからの相対パス（区切りは「/」）
 */
function objectKey(
  prefix: string,
  relativePath: string,
): string
{
  return prefix ? `${prefix}/${relativePath}` : relativePath;
}

/**
 * ファイルの Content-Type を、拡張子から決める。
 *
 * @param relativePath 出力のフォルダからの相対パス
 */
function contentType(
  relativePath: string,
): string
{
  return CONTENT_TYPE_OVERRIDES[extname(relativePath).toLowerCase()] ?? mime.getType(relativePath) ?? CONTENT_TYPE_DEFAULT;
}

/**
 * 公開したページ（PR（Pull Request）のプレビューなど）を、URL を手で組み立てずに開けるようにする
 *
 * @param baseUrl バケットのルートを閲覧するときの URL
 * @param prefix バケットの中の配置先のフォルダ。空文字列ならバケットのルート
 */
function publishedUrl(
  baseUrl: string,
  prefix: string,
): string
{
  return `${baseUrl}/${prefix ? `${prefix}/` : ''}index.html`;
}
