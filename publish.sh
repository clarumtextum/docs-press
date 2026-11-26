#!/usr/bin/env bash
# options の JSON を標準入力で受け取り、ビルドして options の公開先に公開する。
# Bitbucket Pipelines（Node（Node.js）のイメージ）で、導入先のリポジトリのルートをカレントディレクトリにして実行する。
# 手元では、Node を入れなくてよい docker_run.sh build を使う。
#
# 使い方:
#   ./docs-press/publish.sh < options.json
set -euo pipefail

# シンボリックリンク経由で呼ばれても、スクリプトの実体の場所を基準にする
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd -P)"

# options の JSON は標準入力で受け取る。リダイレクトを忘れると端末からの入力を待って止まったように見えるので、先に止める
if [ -t 0 ]; then
  echo "エラー: options の JSON を標準入力で渡してください（例：./docs-press/publish.sh < options.json）" >&2
  exit 1
fi

# 依存パッケージを package-lock.json のとおりに入れる。Pipelines では毎回入れるので、所要時間を出す。
# 標準入力は options の JSON なので、npm には渡さない
PREPARE_START=$SECONDS
npm ci --prefix "$SCRIPT_DIR" --no-audit --no-fund --loglevel=error </dev/null >&2
echo "[docs-press] 時間: 依存パッケージの準備 $((SECONDS - PREPARE_START)) 秒" >&2

exec node "$SCRIPT_DIR/src/main.ts" build
