#!/usr/bin/env bash
# 比較元のコミットから HEAD までに、指定したパスが変わったかを調べて、true か false を標準出力に出す。
# GitHub Actions の changes の job で使う。GitHub Actions の paths: はワークフロー全体の条件で、公開の job だけを絞れないため。
#
# 使い方:
#   ./docs-press/has-changes.sh <比較元のコミット> <パス>...
#
# - 比較できないとき（force push の後など）は、公開が漏れないように、変わったものとして扱う。
# - パスが HEAD になければ止める。git diff は存在しないパスを差分なしとして扱うので、書き間違いで公開が黙って止まるのを防ぐため。
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "エラー: 比較元のコミットと、調べるパスを指定してください（例：./docs-press/has-changes.sh HEAD^1 documents）" >&2
  exit 1
fi

BASE="$1"
shift

for path in "$@"; do
  # cat-file ではなく rev-parse にする。submodule の参照は、指す先のコミットがこのリポジトリの中にないため
  if ! git rev-parse --verify --quiet "HEAD:$path" >/dev/null; then
    echo "エラー: HEAD にパスがありません: $path" >&2
    exit 1
  fi
done

status=0
git diff --quiet "$BASE" HEAD -- "$@" || status=$?
case "$status" in
  0) echo false ;;
  1) echo true ;;
  *)
    echo "警告: $BASE と HEAD を比較できないので、変わったものとして扱います" >&2
    echo true
    ;;
esac
