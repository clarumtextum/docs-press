#!/usr/bin/env node
// Bitbucket Pipelines の引数と環境変数から、publish.sh に渡す options の JSON を作って標準出力に出す。
//
// 使い方（bitbucket-pipelines.yml の step）:
//   ./docs-press/bitbucket-pipelines-options.ts \
//     --documents-directory 'documents' \
//     --s3-prefix 'docs/press/main' \
//     | ./docs-press/publish.sh
//
// - 公開するフォルダと、バケットの中の配置先は、step ごとに引数で明示する（既定値を持たない）。
// - Bitbucket の環境変数（BITBUCKET_*）を読むのは、このスクリプトだけにする。
// - 公開先の環境（バケット、リージョン、CloudFront、閲覧する URL）と認証情報は、DOCS_PRESS_ で始まる Repository variables から読む。
//   AWS_* の環境変数は読まない（プロジェクト自身のデプロイなど、ほかの用途のために空けておく）。
// - 認証は、DOCS_PRESS_AWS_ROLE_ARN があれば IAM（Identity and Access Management）ロール
//   （OIDC（OpenID Connect）のトークンは BITBUCKET_STEP_OIDC_TOKEN から読む）、なければ IAM ユーザーのアクセスキーを使う。
// - git_service は常に加える（リポジトリとコミットは Pipelines が必ず設定する）。公開するフォルダの外のファイルへのリンクを、
//   Bitbucket のファイルを表示する URL にするのに使う。
//   DOCS_PRESS_BITBUCKET_ACCESS_TOKEN があれば、そのトークンも加え、公開したページの URL をコミットのビルドステータスに書き込む
//   （URL を作るために DOCS_PRESS_BASE_URL も要る）。
// - 認証情報をログやエラーメッセージに出さない。
//
// Node の組み込みのモジュールだけを使う。依存パッケージを入れる（publish.sh の npm ci）前に実行されるため。
// src/ からは型だけを import する（import type は実行時に消えるので、zod などの依存パッケージを読み込まない）。
import { parseArgs } from 'node:util';
import type { BitbucketGitServiceOptionsInput } from './src/git-service/bitbucket-git-service.ts';
import type { DocsPressOptionsInput } from './src/options/docs-press-options.ts';
import type { S3PublisherOptionsInput } from './src/web-publisher/s3-publisher-options.ts';

/**
 * 作る options の JSON の形。docs-press が検証するスキーマから作り、項目名や型の食い違いを tsc で見つけられるようにする。
 * 公開先は S3、知らせる先は Bitbucket に限る
 */
type Options = DocsPressOptionsInput & {
  web_publisher: {
    type: 's3';
    s3: S3PublisherOptionsInput;
  };
  git_service: {
    type: 'bitbucket';
    bitbucket: BitbucketGitServiceOptionsInput;
  };
};

const REQUIRED_VARIABLES = [
  'DOCS_PRESS_S3_BUCKET',
  'DOCS_PRESS_AWS_REGION',
];
const ROLE_ARN_VARIABLE = 'DOCS_PRESS_AWS_ROLE_ARN';
/**
 * step に oidc: true を指定したときだけ、Bitbucket が設定する
 */
const OIDC_TOKEN_VARIABLE = 'BITBUCKET_STEP_OIDC_TOKEN';
/**
 * IAM ロールを使わない場合に必須の変数
 */
const ACCESS_KEY_VARIABLES = [
  'DOCS_PRESS_AWS_ACCESS_KEY_ID',
  'DOCS_PRESS_AWS_SECRET_ACCESS_KEY',
];
const BITBUCKET_ACCESS_TOKEN_VARIABLE = 'DOCS_PRESS_BITBUCKET_ACCESS_TOKEN';

main();

/**
 * 必要な Repository variables がそろっているかを確かめ、docs-press の options の JSON を標準出力に書き出す。
 */
function main(): void {
  const { documentsDirectory, s3Prefix } = parseArguments();
  const missing = requiredVariables().filter((name) => environmentVariable(name) === null);
  if (missing.length > 0) {
    fail(`Repository variables に次の変数を設定してください: ${missing.join(', ')}`);
  }
  if (usesRole() && environmentVariable(OIDC_TOKEN_VARIABLE) === null) {
    fail(`${ROLE_ARN_VARIABLE} を使うには、step に oidc: true を指定してください（${OIDC_TOKEN_VARIABLE} がありません）`);
  }
  process.stdout.write(JSON.stringify(options(documentsDirectory, s3Prefix)));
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
 * 引数と環境変数から、docs-press に渡す options を組み立てる。
 *
 * @param documentsDirectory 公開するフォルダ（--documents-directory）
 * @param s3Prefix バケットの中の配置先（--s3-prefix）
 */
function options(
  documentsDirectory: string,
  s3Prefix: string,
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
        credentials: credentials(),
      },
    },
  };
}

/**
 * トークンがなければ access_token は null（ビルドステータスは書き込まない）
 */
function gitService(): Options['git_service'] {
  return {
    type: 'bitbucket',
    bitbucket: {
      repository: requiredEnvironmentVariable('BITBUCKET_REPO_FULL_NAME'),
      commit: requiredEnvironmentVariable('BITBUCKET_COMMIT'),
      access_token: environmentVariable(BITBUCKET_ACCESS_TOKEN_VARIABLE),
    },
  };
}

/**
 * 使わない方式の値は入れない。options の JSON に、使わない認証情報を含めないため
 */
function credentials(): S3PublisherOptionsInput['credentials'] {
  if (usesRole()) {
    return {
      role_arn: environmentVariable(ROLE_ARN_VARIABLE),
      web_identity_token: environmentVariable(OIDC_TOKEN_VARIABLE),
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
 * 空文字列は未設定と同じに扱う。Repository variables を空の値で定義した場合も「指定なし」とするため。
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
 * 必須の変数。DOCS_PRESS_ の変数は main でまとめて確かめるので、ここで失敗するのは Bitbucket が設定するはずの変数がない場合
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
