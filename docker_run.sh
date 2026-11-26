#!/usr/bin/env bash
# docs-press を Docker のコンテナの中で実行する。導入先に Node（Node.js）を入れず、npm install もしなくてよいように、
# node_modules を含むイメージ（docker/Dockerfile）を使う。
#
# 使い方（導入先のリポジトリのルートで実行する）:
#   ./docs-press/docker_run.sh build [--publish_base_path path] < options.json
#                                                       ビルドして、options の公開先に出力する。--publish_base_path は配信する URL のパス（local の公開先だけ。例：/bucket/aaa/）
#   ./docs-press/docker_run.sh dev [port] < options.json
#                                                       開発サーバーを http://localhost:port/ で起動する（md の編集がすぐ反映される）
#   ./docs-press/docker_run.sh preview [dir] [port] [--publish_base_path path]
#                                                       dir（既定 documents/_publish_docs_press）を http://localhost:port/ で配信する。--publish_base_path を付けて build したら、同じ値を指定する
#   ./docs-press/docker_run.sh lint                     ESLint と型チェック（tsc --noEmit）を実行する
#   ./docs-press/docker_run.sh test                     テスト（tests/ の *.test.ts）を実行する
#   ./docs-press/docker_run.sh audit                    依存パッケージの署名と、npm audit の指摘を確かめる
#   ./docs-press/docker_run.sh shell                    コンテナの中でシェルを開く
#
# ポートは、引数 > リポジトリのルートの .env の DOCS_PRESS_DEV_PORT・DOCS_PRESS_PREVIEW_PORT > 既定（dev は 28091、preview は 28090）の順に決まる。
set -euo pipefail

# シンボリックリンク経由で呼ばれても、スクリプトの実体の場所を基準にする
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd -P)"
REPO_ROOT="$(pwd -P)"
IMAGE="docs-press-dev"
WORK_DIR="/work"
# docker/Dockerfile で node_modules を入れた場所
PACKAGE_DIR="/opt/docs-press"
# PACKAGE_DIR の下。ここに docs-press のソースをマウントする
APP_DIR="$PACKAGE_DIR/app"
# よく使われる番号と Linux の一時ポートの範囲（32768〜60999）を避けた番号
DEFAULT_PREVIEW_PORT="28090"
DEFAULT_DEV_PORT="28091"
DEFAULT_PREVIEW_DIR="documents/_publish_docs_press"

usage() {
  # 先頭のコメントの「使い方」の部分を表示する
  sed -n '/^# 使い方/,/^set -euo pipefail/p' "$SCRIPT_DIR/docker_run.sh" | grep '^#' | sed 's/^# \{0,1\}//' >&2
}

# リポジトリのルートの .env から、指定した名前の値を読む（なければ空）。
# .env をシェルとして実行しない（source しない）よう、KEY=VALUE の行だけを読む。手元の環境変数は見ない。
read_dotenv() {
  local name="$1"
  local file="$REPO_ROOT/.env"
  [ -f "$file" ] || return 0
  sed -n "s/^[[:space:]]*$name[[:space:]]*=[[:space:]]*//p" "$file" | tail -n 1 | tr -d '\r' | sed -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

# ポートを、引数 > .env > 既定の順に決める
resolve_port() {
  local argument="$1" name="$2" default="$3" port
  port="${argument:-$(read_dotenv "$name")}"
  port="${port:-$default}"
  if ! [[ "$port" =~ ^[0-9]+$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    echo "エラー: ポートは 1〜65535 の数字で指定してください: $port" >&2
    exit 1
  fi
  echo "$port"
}

if [ "$#" -lt 1 ]; then
  usage
  exit 1
fi
COMMAND="$1"
shift
case "$COMMAND" in
  build | dev | preview | lint | test | audit | shell) ;;
  *)
    echo "エラー: 不明なコマンドです: $COMMAND" >&2
    usage
    exit 1
    ;;
esac

# docs-press はリポジトリの中（ルートそのもの、または submodule）にあること
case "$SCRIPT_DIR" in
  "$REPO_ROOT" | "$REPO_ROOT"/*) ;;
  *)
    echo "エラー: リポジトリのルート（docs-press を含むフォルダ）で実行してください" >&2
    exit 1
    ;;
esac

# build と dev は options の JSON を標準入力で受け取る。リダイレクトを忘れると端末からの入力を待って止まったように見えるので、
# イメージを準備する前に止める
if { [ "$COMMAND" = "build" ] || [ "$COMMAND" = "dev" ]; } && [ -t 0 ]; then
  echo "エラー: options の JSON を標準入力で渡してください（例：./docs-press/docker_run.sh $COMMAND < docs_press_options.local.json）" >&2
  exit 1
fi

echo "Docker のイメージを準備しています（初回は数分かかります）..." >&2
docker build --quiet --tag "$IMAGE" --file "$SCRIPT_DIR/docker/Dockerfile" "$SCRIPT_DIR" >/dev/null

# 端末から実行したときだけ --tty を付ける（パイプやスクリプトから実行すると、--tty はエラーになるため）
TTY=()
if [ -t 0 ] && [ -t 1 ]; then
  TTY=(--tty)
fi

# 手元のユーザー ID で実行し、作られるファイルの持ち主を手元のユーザーにする。
# 導入先のリポジトリは /work に、docs-press のソースは node_modules のある場所の下にマウントする
RUN=(docker run --rm --init --user "$(id -u):$(id -g)" --env HOME=/tmp
  --volume "$REPO_ROOT:$WORK_DIR" --volume "$SCRIPT_DIR:$APP_DIR" --workdir "$WORK_DIR")

MAIN="$APP_DIR/src/main.ts"

case "$COMMAND" in
  build)
    # options の JSON を標準入力で渡すので、--tty（端末）は付けない
    exec "${RUN[@]}" --interactive "$IMAGE" node "$MAIN" build "$@"
    ;;
  dev)
    PORT="$(resolve_port "${1:-}" DOCS_PRESS_DEV_PORT "$DEFAULT_DEV_PORT")"
    echo "http://localhost:$PORT/ で開発サーバーを起動します（止めるときは Ctrl+C）" >&2
    # 手元の 127.0.0.1 だけで待ち受け、ほかのパソコンからは見えないようにする。
    # コンテナの中と手元で同じポートにするのは、ブラウザが HMR（Hot Module Replacement）の接続に同じポートを使うため
    exec "${RUN[@]}" --interactive --publish "127.0.0.1:$PORT:$PORT" "$IMAGE" node "$MAIN" dev --port "$PORT"
    ;;
  preview)
    # dir と port は位置で指定するので、--publish_base_path を分けて取り出す
    POSITIONALS=()
    PUBLISH_BASE_PATH_ARGUMENT=()
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --publish_base_path)
          if [ "$#" -lt 2 ]; then
            echo "エラー: --publish_base_path の値を指定してください" >&2
            exit 1
          fi
          PUBLISH_BASE_PATH_ARGUMENT=(--publish_base_path "$2")
          shift 2
          ;;
        --publish_base_path=*)
          PUBLISH_BASE_PATH_ARGUMENT=("$1")
          shift
          ;;
        *)
          POSITIONALS+=("$1")
          shift
          ;;
      esac
    done
    DIR="${POSITIONALS[0]:-$DEFAULT_PREVIEW_DIR}"
    PORT="$(resolve_port "${POSITIONALS[1]:-}" DOCS_PRESS_PREVIEW_PORT "$DEFAULT_PREVIEW_PORT")"
    if [ ! -d "$REPO_ROOT/$DIR" ]; then
      echo "エラー: $DIR がありません。先に build を実行してください" >&2
      exit 1
    fi
    # 配信する URL は、--publish_base_path の形をそろえる main.ts が表示する
    exec "${RUN[@]}" --interactive "${TTY[@]}" --publish "127.0.0.1:$PORT:$PORT" "$IMAGE" \
      node "$MAIN" preview --directory "$DIR" --port "$PORT" "${PUBLISH_BASE_PATH_ARGUMENT[@]}"
    ;;
  lint)
    # ESLint が失敗しても型チェックまで実行し、両方の問題を一度に表示する
    exec "${RUN[@]}" --interactive "${TTY[@]}" --workdir "$APP_DIR" "$IMAGE" bash -c \
      'status=0; npm run --silent lint:eslint || status=1; npm run --silent lint:types || status=1; exit "$status"'
    ;;
  test)
    exec "${RUN[@]}" --interactive "${TTY[@]}" --workdir "$APP_DIR" "$IMAGE" npm run --silent test
    ;;
  audit)
    # 署名は入れたパッケージ（node_modules）で確かめるので、イメージに入れた PACKAGE_DIR で実行する。
    # イメージは package.json と package-lock.json が変わると作り直されるので、APP_DIR のものと同じ版が入っている。
    # 署名の検査が失敗しても npm audit まで実行し、両方の問題を一度に表示する
    exec "${RUN[@]}" --interactive "${TTY[@]}" --workdir "$PACKAGE_DIR" "$IMAGE" bash -c \
      'status=0; npm audit signatures || status=1
      (npm audit --json || true) | node app/npm-audit-check.ts --allowlist app/npm-audit-allowlist.json || status=1; exit "$status"'
    ;;
  shell)
    exec "${RUN[@]}" --interactive "${TTY[@]}" "$IMAGE" bash
    ;;
esac
