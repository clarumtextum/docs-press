#!/usr/bin/env bash
# 手元の .env から、S3 に公開する options の JSON を作って標準出力に出す（bitbucket-pipelines-options.ts の手元版）。
# JSON は jq で組み立てる。
#
# 使い方（導入先のリポジトリのルートで実行する）:
#   ./docs-press/local-s3-options.sh \
#     --documents-directory 'documents' \
#     --s3-prefix 'docs/press/local' \
#     | ./docs-press/docker_run.sh build
#
# - 公開するフォルダと、バケットの中の配置先は、引数で明示する（既定値を持たない）。
# - 公開先の環境と認証情報は、リポジトリのルートの .env の、DOCS_PRESS_ で始まる変数（Repository variables と同じ名前）から読む。
#   手元の環境変数は見ない。
# - 認証は IAM（Identity and Access Management）ユーザーのアクセスキーだけ。IAM ロールは、引き受けるための
#   OIDC（OpenID Connect）のトークンが手元にないので使えない（DOCS_PRESS_AWS_ROLE_ARN は読まない）。
# - 認証情報をログやエラーメッセージに出さない。jq にも引数ではなく環境変数で渡す（引数はほかのユーザーからも見えるため）。
set -euo pipefail

# シンボリックリンク経由で呼ばれても、スクリプトの実体の場所を基準にする
SCRIPT_FILE="$(readlink -f "$0")"
DOTENV_FILE="$(pwd -P)/.env"
REQUIRED_VARIABLES=(DOCS_PRESS_S3_BUCKET DOCS_PRESS_AWS_REGION DOCS_PRESS_AWS_ACCESS_KEY_ID DOCS_PRESS_AWS_SECRET_ACCESS_KEY)

usage() {
  # 先頭のコメントの「使い方」の部分を表示する
  sed -n '/^# 使い方/,/^set -euo pipefail/p' "$SCRIPT_FILE" | grep '^#' | sed 's/^# \{0,1\}//' >&2
}

fail() {
  echo "エラー: $1" >&2
  exit 1
}

# .env から、指定した名前の値を読む（なければ空）。docker_run.sh の read_dotenv と同じ読み方。
# .env をシェルとして実行しない（source しない）よう、KEY=VALUE の行だけを読む。
read_dotenv() {
  local name="$1"
  sed -n "s/^[[:space:]]*$name[[:space:]]*=[[:space:]]*//p" "$DOTENV_FILE" | tail -n 1 | tr -d '\r' | sed -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

# どちらも既定値を持たず必須にする。公開する内容と公開先を、コマンドを読めば分かるようにするため。
# --s3-prefix は空文字列（バケットのルート）も指定できるので、値の有無ではなく、指定されたかどうかで判定する
DOCUMENTS_DIRECTORY=""
S3_PREFIX=""
HAS_DOCUMENTS_DIRECTORY=false
HAS_S3_PREFIX=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    --documents-directory | --s3-prefix)
      [ "$#" -ge 2 ] || fail "$1 の値を指定してください"
      if [ "$1" = "--documents-directory" ]; then
        DOCUMENTS_DIRECTORY="$2"
        HAS_DOCUMENTS_DIRECTORY=true
      else
        S3_PREFIX="$2"
        HAS_S3_PREFIX=true
      fi
      shift 2
      ;;
    *)
      usage
      fail "知らない引数です: $1"
      ;;
  esac
done
if [ "$HAS_DOCUMENTS_DIRECTORY" = false ] || [ "$HAS_S3_PREFIX" = false ]; then
  fail "--documents-directory（公開するフォルダ。リポジトリのルートからの相対パス）と--s3-prefix（バケットの中の配置先。空文字列ならバケットのルート）を指定してください"
fi

command -v jq >/dev/null || fail "jq が見つかりません。jq を入れてください"
[ -f "$DOTENV_FILE" ] || fail "リポジトリのルートに .env がありません: $DOTENV_FILE"

MISSING=()
for name in "${REQUIRED_VARIABLES[@]}"; do
  [ -n "$(read_dotenv "$name")" ] || MISSING+=("$name")
done
if [ "${#MISSING[@]}" -gt 0 ]; then
  JOINED="$(printf ', %s' "${MISSING[@]}")"
  fail ".env に次の変数を設定してください: ${JOINED:2}"
fi

# 値のない任意の項目（cloudfront_distribution_id、base_url）は出さない
DOCUMENTS_DIRECTORY="$DOCUMENTS_DIRECTORY" \
S3_PREFIX="$S3_PREFIX" \
S3_BUCKET="$(read_dotenv DOCS_PRESS_S3_BUCKET)" \
REGION="$(read_dotenv DOCS_PRESS_AWS_REGION)" \
CLOUDFRONT_DISTRIBUTION_ID="$(read_dotenv DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID)" \
BASE_URL="$(read_dotenv DOCS_PRESS_BASE_URL)" \
ACCESS_KEY_ID="$(read_dotenv DOCS_PRESS_AWS_ACCESS_KEY_ID)" \
SECRET_ACCESS_KEY="$(read_dotenv DOCS_PRESS_AWS_SECRET_ACCESS_KEY)" \
  jq -n '{
    documents_directory: $ENV.DOCUMENTS_DIRECTORY,
    web_publisher: {
      type: "s3",
      s3: ({
        bucket: $ENV.S3_BUCKET,
        prefix: $ENV.S3_PREFIX,
        region: $ENV.REGION,
        cloudfront_distribution_id: $ENV.CLOUDFRONT_DISTRIBUTION_ID,
        base_url: $ENV.BASE_URL,
        credentials: { access_key_id: $ENV.ACCESS_KEY_ID, secret_access_key: $ENV.SECRET_ACCESS_KEY }
      } | with_entries(select(.key == "prefix" or .value != "")))
    }
  }'
