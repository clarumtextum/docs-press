// has-changes.sh は、引数を読んで標準出力に出すスクリプトなので、別のプロセスとして実行して確かめる。
// テストを実行するイメージ（node:24-slim）には git がないので、終了コードを指定できる偽物の git を PATH の先頭に置く。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { APP_DIRECTORY } from '../src/work-directory/work-directories.ts';
import { createTemporaryDirectory, writeFiles } from './helpers/temporary-directory.ts';

const SCRIPT = join(APP_DIRECTORY, 'has-changes.sh');

/**
 * 呼ばれた引数を GIT_ARGUMENTS_FILE に書き、rev-parse は MISSING_PATH だけ失敗にし、diff は DIFF_STATUS で終わる
 */
const FAKE_GIT = `#!/usr/bin/env bash
echo "$*" >> "$GIT_ARGUMENTS_FILE"
case "$1" in
  rev-parse)
    [ "$4" != "HEAD:$MISSING_PATH" ]
    ;;
  diff)
    exit "$DIFF_STATUS"
    ;;
esac
`;

describe('has-changes.sh', () => {
  it('指定したパスに差分があれば true を出す', (context) => {
    const result = run(context, ['base-commit', 'documents', 'src'], { DIFF_STATUS: '1' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, 'true\n');
    assert.equal(result.stderr, '');
    assert.match(result.gitArguments, /^diff --quiet base-commit HEAD -- documents src$/m);
  });

  it('差分がなければ false を出す', (context) => {
    const result = run(context, ['base-commit', 'documents'], { DIFF_STATUS: '0' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, 'false\n');
  });

  it('比較できなければ、警告を出して true を出す（公開が漏れないように）', (context) => {
    const result = run(context, ['base-commit', 'documents'], { DIFF_STATUS: '128' });
    assert.equal(result.status, 0);
    assert.equal(result.stdout, 'true\n');
    assert.match(result.stderr, /^警告: base-commit と HEAD を比較できないので、変わったものとして扱います\n$/);
  });

  it('HEAD にないパスを指定したら止める（書き間違いで公開が黙って止まらないように）', (context) => {
    const result = run(context, ['base-commit', 'documents', 'no-such-path'], { DIFF_STATUS: '0', MISSING_PATH: 'no-such-path' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'エラー: HEAD にパスがありません: no-such-path\n');
    assert.doesNotMatch(result.gitArguments, /^diff/m);
  });

  it('パスを指定しなければ止める', (context) => {
    for (const argumentList of [[], ['base-commit']]) {
      const result = run(context, argumentList, { DIFF_STATUS: '0' });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /^エラー: 比較元のコミットと、調べるパスを指定してください/);
      assert.equal(result.stdout, '');
    }
  });
});

/**
 * 偽の git を PATH に置いてスクリプトを動かし、終了コード・出力・git に渡した引数を返す。
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param argumentList スクリプトの引数
 * @param environment スクリプトに渡す環境変数（PATH などに足す）
 */
function run(
  context: TestContext,
  argumentList: string[],
  environment: Record<string, string>,
): {
  status: number | null;
  stdout: string;
  stderr: string;
  gitArguments: string;
}
{
  const directory = createTemporaryDirectory(context);
  const gitArgumentsFile = join(directory, 'git-arguments');
  writeFiles(directory, { 'bin/git': FAKE_GIT, 'git-arguments': '' });
  chmodSync(join(directory, 'bin/git'), 0o755);
  const result = spawnSync(SCRIPT, argumentList, {
    env: {
      PATH: `${join(directory, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`,
      GIT_ARGUMENTS_FILE: gitArgumentsFile,
      MISSING_PATH: '',
      ...environment,
    },
    encoding: 'utf8',
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    gitArguments: readFileSync(gitArgumentsFile, 'utf8'),
  };
}
