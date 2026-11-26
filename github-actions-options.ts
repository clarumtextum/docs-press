#!/usr/bin/env node
// GitHub Actions の引数と環境変数から、publish.sh に渡す options の JSON を作って標準出力に出す。
//
// 使い方（.github/workflows/ の step）:
//   ./docs-press/github-actions-options.ts \
//     --documents-directory 'documents' \
//     --s3-prefix 'docs/press/main' \
//     | ./docs-press/publish.sh
//
// - 公開するフォルダと、バケットの中の配置先は、step ごとに引数で明示する（既定値を持たない）。
// - GitHub Actions の環境変数（ACTIONS_*）を読むのは、このスクリプトだけにする。
// - 公開先の環境（バケット、リージョン、CloudFront、閲覧する URL）と認証情報は、DOCS_PRESS_ で始まる環境変数から読む。
//   GitHub Actions は Variables と Secrets を環境変数にしないので、step の env で vars.* と secrets.* から渡す。
//   AWS_* の環境変数は読まない（プロジェクト自身のデプロイなど、ほかの用途のために空けておく）。
// - 認証は、DOCS_PRESS_AWS_ROLE_ARN があれば IAM（Identity and Access Management）ロール
//   （OIDC（OpenID Connect）のトークンは、ACTIONS_ID_TOKEN_REQUEST_URL に問い合わせて発行する）、なければ IAM ユーザーのアクセスキーを使う。
// - git_service は常に加える（リポジトリとコミットは GitHub Actions が必ず設定する）。公開するフォルダの外のファイルへのリンクを、
//   GitHub のファイルを表示する URL にするのに使う。
//   DOCS_PRESS_GITHUB_TOKEN（step の env で secrets.GITHUB_TOKEN から渡す）があれば、そのトークンも加え、公開したページの URL を
//   コミットのステータスに書き込む（URL を作るために DOCS_PRESS_BASE_URL も要る）。
//   コミットは、PR では、GITHUB_SHA（GitHub が作ったマージコミット）ではなく、イベントの JSON（GITHUB_EVENT_PATH）にある PR の先頭のコミットにする。
// - 認証情報をログやエラーメッセージに出さない。
// - OIDC のトークンは出さないが、中身のうち iss、aud、sub だけはログに出す（IAM ロールの信頼ポリシーの条件を合わせるため。どれも秘密ではない）。
//
// Node の組み込みのモジュールだけを使う。依存パッケージを入れる（publish.sh の npm ci）前に実行されるため。
// src/ からは型だけを import する（import type は実行時に消えるので、zod などの依存パッケージを読み込まない）。
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { GithubGitServiceOptionsInput } from './src/git-service/github-git-service.ts';
import type { DocsPressOptionsInput } from './src/options/docs-press-options.ts';
import type { S3PublisherOptionsInput } from './src/web-publisher/s3-publisher-options.ts';

/**
 * 作る options の JSON の形。docs-press が検証するスキーマから作り、項目名や型の食い違いを tsc で見つけられるようにする。
 * 公開先は S3、知らせる先は GitHub に限る
 */
type Options = DocsPressOptionsInput & {
  web_publisher: {
    type: 's3';
    s3: S3PublisherOptionsInput;
  };
  git_service: {
    type: 'github';
    github: GithubGitServiceOptionsInput;
  };
};

const REQUIRED_VARIABLES = [
  'DOCS_PRESS_S3_BUCKET',
  'DOCS_PRESS_AWS_REGION',
];
const ROLE_ARN_VARIABLE = 'DOCS_PRESS_AWS_ROLE_ARN';
/**
 * job に permissions: id-token: write を指定したときだけ、GitHub Actions が設定する
 */
const OIDC_REQUEST_VARIABLES = [
  'ACTIONS_ID_TOKEN_REQUEST_URL',
  'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
];
/**
 * OIDC のトークンの aud。AWS の ID プロバイダに登録する Audience と揃える
 */
const OIDC_AUDIENCE = 'sts.amazonaws.com';
/**
 * IAM ロールを使わない場合に必須の変数
 */
const ACCESS_KEY_VARIABLES = [
  'DOCS_PRESS_AWS_ACCESS_KEY_ID',
  'DOCS_PRESS_AWS_SECRET_ACCESS_KEY',
];
/**
 * ログに出す OIDC のトークンの値。IAM ロールの信頼ポリシーの条件（ID プロバイダ、Audience、sub）と比べるもの。
 * どれも秘密ではない（GitHub の URL、docs-press が指定した Audience、リポジトリ名と ref）。
 * 実行した人のユーザー名（actor）など、条件に使わない値は出さない
 */
const LOGGED_CLAIMS = [
  'iss',
  'aud',
  'sub',
];
/**
 * GitHub Actions が job ごとに発行する GITHUB_TOKEN。GitHub Actions は環境変数にしないので、step の env で渡す
 */
const GITHUB_TOKEN_VARIABLE = 'DOCS_PRESS_GITHUB_TOKEN';
/**
 * GITHUB_SHA が PR の先頭のコミットではなく、マージコミットになるイベント
 */
const PULL_REQUEST_EVENTS = [
  'pull_request',
  'pull_request_target',
];

await main();

/**
 * 必要な環境変数がそろっているかを確かめ、IAM ロールを使うときは OIDC のトークンを取ってから、docs-press の options の JSON を標準出力に書き出す。
 */
async function main(): Promise<void> {
  const { documentsDirectory, s3Prefix } = parseArguments();
  const missing = requiredVariables().filter((name) => environmentVariable(name) === null);
  if (missing.length > 0) {
    fail(`step の env に次の変数を設定してください（vars.* か secrets.* から渡す）: ${missing.join(', ')}`);
  }
  if (usesRole() && OIDC_REQUEST_VARIABLES.some((name) => environmentVariable(name) === null)) {
    fail(
      `${ROLE_ARN_VARIABLE} を使うには、job に permissions: id-token: write を指定してください` +
        `（${OIDC_REQUEST_VARIABLES.join('、')} がありません）`,
    );
  }
  const webIdentityToken = usesRole() ? await requestOidcToken() : null;
  if (webIdentityToken !== null) {
    logTokenClaims(webIdentityToken);
  }
  process.stdout.write(JSON.stringify(options(documentsDirectory, s3Prefix, webIdentityToken)));
}

/**
 * コマンドの引数を読む。どちらも既定値を持たず必須にする。公開する内容と公開先を、step を読めば分かるようにするため。
 *
 * @returns documentsDirectory はリポジトリのルートからの相対パス。s3Prefix はバケットの中の配置先（空文字列ならバケットのルート）
 */
function parseArguments(): {
  documentsDirectory: string;
  s3Prefix: string;
} {
  const { values } = parseArgs({
    options: {
      'documents-directory': { type: 'string' },
      's3-prefix': { type: 'string' },
    },
  });
  const documentsDirectory = values['documents-directory'] ?? null;
  const s3Prefix = values['s3-prefix'] ?? null;
  if (documentsDirectory === null || s3Prefix === null) {
    fail(
      '--documents-directory（公開するフォルダ。リポジトリのルートからの相対パス）と' +
        '--s3-prefix（バケットの中の配置先。空文字列ならバケットのルート）を指定してください',
    );
  }
  return { documentsDirectory, s3Prefix };
}

/**
 * GitHub Actions の OIDC のトークンを発行する。
 * トークンは環境変数にはなく、ACTIONS_ID_TOKEN_REQUEST_URL に ACTIONS_ID_TOKEN_REQUEST_TOKEN で問い合わせて受け取る
 */
async function requestOidcToken(): Promise<string> {
  const url = new URL(requiredEnvironmentVariable('ACTIONS_ID_TOKEN_REQUEST_URL'));
  url.searchParams.set('audience', OIDC_AUDIENCE);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${requiredEnvironmentVariable('ACTIONS_ID_TOKEN_REQUEST_TOKEN')}` },
    });
  } catch {
    fail('OIDC のトークンを発行できませんでした（ACTIONS_ID_TOKEN_REQUEST_URL に接続できません）');
  }
  if (!response.ok) {
    fail(`OIDC のトークンを発行できませんでした（HTTP ${response.status}）`);
  }
  const token = tokenValue(await response.json().catch(() => null));
  if (token === null) {
    fail('OIDC のトークンを発行できませんでした（応答に value がありません）');
  }
  return token;
}

/**
 * 応答の JSON（{"value": "<トークン>"}）からトークンを取り出す
 *
 * @param body トークンの応答を JSON として読んだ値
 * @returns トークン。形が違うか空文字列なら null
 */
function tokenValue(
  body: unknown,
): string | null
{
  if (typeof body !== 'object' || body === null || !('value' in body) || typeof body.value !== 'string') {
    return null;
  }
  return body.value === '' ? null : body.value;
}

/**
 * トークンの iss、aud、sub を標準エラー出力に出す（標準出力は options の JSON なので混ぜない）。
 * AssumeRoleWithWebIdentity が AccessDenied になったとき、信頼ポリシーの sub の条件をこの値に合わせられるようにするため。
 * トークンそのもの（署名を含む）は、読み取れなかったときも含めて出さない。盗まれると、有効な間はロールを引き受けられるため
 *
 * @param token OIDC のトークン（JWT）
 */
function logTokenClaims(
  token: string,
): void
{
  const claims = tokenClaims(token);
  if (claims === null) {
    console.error(`[docs-press] 警告: OIDC のトークンの中身（${LOGGED_CLAIMS.join('、')}）を読み取れませんでした`);
    return;
  }
  console.error('[docs-press] OIDC のトークンの値（IAM ロールの信頼ポリシーの条件と比べる）:');
  for (const name of LOGGED_CLAIMS) {
    console.error(`[docs-press]   ${name}: ${claimText(claims.get(name)) ?? '（なし）'}`);
  }
}

/**
 * JWT（JSON Web Token）の 2 つ目の部分（ヘッダー.中身.署名 の中身）を読む。署名は確かめない（確かめるのは AWS）
 *
 * @param token OIDC のトークン（JWT）
 * @returns 中身の値。JWT の形でないか、中身が JSON のオブジェクトでなければ null
 */
function tokenClaims(
  token: string,
): Map<string, unknown> | null
{
  const payload = token.split('.')[1] ?? null;
  if (payload === null) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null;
  }
  return new Map<string, unknown>(Object.entries(body));
}

/**
 * OIDC のトークンの中身の値を、エラーメッセージに出せる文字列にする。
 *
 * @param value トークンの中身の 1 つの値
 * @returns 文字列ならそのまま、文字列の配列（aud は配列のこともある）なら「, 」でつないだもの。それ以外は null
 */
function claimText(
  value: unknown,
): string | null
{
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.join(', ');
  }
  return null;
}

/**
 * 引数と環境変数から、docs-press に渡す options を組み立てる。
 *
 * @param documentsDirectory 公開するフォルダ（--documents-directory）
 * @param s3Prefix バケットの中の配置先（--s3-prefix）
 * @param webIdentityToken OIDC のトークン。IAM ロールを使わない場合は null
 */
function options(
  documentsDirectory: string,
  s3Prefix: string,
  webIdentityToken: string | null,
): Options
{
  return {
    documents_directory: documentsDirectory,
    git_service: gitService(),
    web_publisher: {
      type: 's3',
      s3: {
        bucket: requiredEnvironmentVariable('DOCS_PRESS_S3_BUCKET'),
        prefix: s3Prefix,
        region: requiredEnvironmentVariable('DOCS_PRESS_AWS_REGION'),
        cloudfront_distribution_id: environmentVariable('DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID'),
        base_url: environmentVariable('DOCS_PRESS_BASE_URL'),
        credentials: credentials(webIdentityToken),
      },
    },
  };
}

/**
 * トークンがなければ access_token は null（コミットのステータスは書き込まない）
 */
function gitService(): Options['git_service'] {
  return {
    type: 'github',
    github: {
      repository: requiredEnvironmentVariable('GITHUB_REPOSITORY'),
      commit: buildCommit(),
      access_token: environmentVariable(GITHUB_TOKEN_VARIABLE),
    },
  };
}

/**
 * ビルドしているコミット（ステータスを書き込む先と、ファイルへのリンクの版）。PR のイベントでは PR の先頭のコミット
 * （PR の画面に出るのはこのコミットのステータスのため。マージコミットは PR を閉じると消えるので、リンクにも向かない）、
 * それ以外では GITHUB_SHA
 */
function buildCommit(): string {
  if (!PULL_REQUEST_EVENTS.includes(requiredEnvironmentVariable('GITHUB_EVENT_NAME'))) {
    return requiredEnvironmentVariable('GITHUB_SHA');
  }
  let event: unknown;
  try {
    event = JSON.parse(readFileSync(requiredEnvironmentVariable('GITHUB_EVENT_PATH'), 'utf8'));
  } catch {
    fail('GITHUB_EVENT_PATH のイベントの JSON を読めませんでした');
  }
  const commit = property(property(property(event, 'pull_request'), 'head'), 'sha');
  if (typeof commit !== 'string' || commit === '') {
    fail('GITHUB_EVENT_PATH のイベントの JSON に、PR の先頭のコミット（pull_request.head.sha）がありません');
  }
  return commit;
}

/**
 * 型の分からない値から、名前で項目の値を取り出す。
 *
 * @param value 値を取り出すオブジェクト
 * @param name 取り出す項目の名前
 * @returns value がオブジェクトなら、その name の値。それ以外は null
 */
function property(
  value: unknown,
  name: string,
): unknown
{
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  return new Map<string, unknown>(Object.entries(value)).get(name) ?? null;
}

/**
 * 使わない方式の値は入れない。options の JSON に、使わない認証情報を含めないため
 *
 * @param webIdentityToken OIDC のトークン。IAM ロールを使わないなら null
 */
function credentials(
  webIdentityToken: string | null,
): S3PublisherOptionsInput['credentials']
{
  if (usesRole()) {
    return {
      role_arn: environmentVariable(ROLE_ARN_VARIABLE),
      web_identity_token: webIdentityToken,
    };
  }
  return {
    access_key_id: environmentVariable('DOCS_PRESS_AWS_ACCESS_KEY_ID'),
    secret_access_key: environmentVariable('DOCS_PRESS_AWS_SECRET_ACCESS_KEY'),
  };
}

/**
 * 設定が必要な環境変数の名前を返す。IAM ロールを使わないときは、アクセスキーの変数も含める。
 */
function requiredVariables(): string[] {
  return usesRole() ? REQUIRED_VARIABLES : [...REQUIRED_VARIABLES, ...ACCESS_KEY_VARIABLES];
}

/**
 * IAM ロールで認証するか（ロールの ARN の変数があるか）を返す。
 */
function usesRole(): boolean {
  return environmentVariable(ROLE_ARN_VARIABLE) !== null;
}

/**
 * 空文字列は未設定と同じに扱う。step の env で、定義されていない vars.* や secrets.* を渡すと空文字列になるため。
 *
 * @param name 環境変数の名前
 * @returns 変数の値。未設定か空文字列なら null
 */
function environmentVariable(
  name: string,
): string | null
{
  const value = process.env[name] ?? '';
  return value === '' ? null : value;
}

/**
 * 必須の変数。DOCS_PRESS_ の変数は main で先に確かめるので、ここで失敗するのは確かめ漏れがあるか、GitHub Actions が設定するはずの変数がない場合
 *
 * @param name 環境変数の名前
 */
function requiredEnvironmentVariable(
  name: string,
): string
{
  const value = environmentVariable(name);
  if (value === null) {
    fail(`環境変数 ${name} がありません`);
  }
  return value;
}

/**
 * メッセージには変数の名前だけを含め、値は含めない（認証情報がログに出ないようにするため）
 *
 * @param message 出すエラーのメッセージ
 */
function fail(
  message: string,
): never
{
  console.error(`エラー: ${message}`);
  process.exit(1);
}
