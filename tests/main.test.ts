// main.ts は、引数と標準入力を読むコマンドの入り口なので、別のプロセスとして実行して確かめる。
// ビルド・配信の前に止まる場合（引数や options の誤り）だけを確かめる。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { APP_DIRECTORY } from '../src/work-directory/work-directories.ts';
import { createTemporaryDirectory, writeFiles } from './helpers/temporary-directory.ts';

const MAIN = join(APP_DIRECTORY, 'src', 'main.ts');

describe('main.ts', () => {
  it('不明なコマンドは止める', (context) => {
    assert.deepEqual(run(context, ['deploy']), { status: 1, stderr: 'エラー: 不明なコマンドです: deploy\n' });
    assert.deepEqual(run(context, []), { status: 1, stderr: 'エラー: 不明なコマンドです: （なし）\n' });
  });

  it('ポートが 1〜65535 の整数でなければ止める', (context) => {
    for (const port of ['0', '65536', '80.5', 'http']) {
      assert.deepEqual(run(context, ['dev', '--port', port]), {
        status: 1,
        stderr: `エラー: ポートは 1〜65535 の数字で指定してください: ${port}\n`,
      });
    }
    assert.deepEqual(run(context, ['preview', '--directory', '_publish']), {
      status: 1,
      stderr: 'エラー: ポートは 1〜65535 の数字で指定してください: （なし）\n',
    });
  });

  it('知らないオプションや、値のないオプションは止める', (context) => {
    for (const argumentList of [['build', '--bse', '/aaa/'], ['build', '--publish_base_path']]) {
      const { status, stderr } = run(context, argumentList);
      assert.equal(status, 1);
      assert.match(stderr, /^エラー: 引数が誤っています: /);
    }
  });

  it('余分な引数は止める（--publish_base_path を付け忘れた値を無視してビルドしないように）', (context) => {
    assert.deepEqual(run(context, ['build', '/bucket/aaa/']), { status: 1, stderr: 'エラー: 余分な引数があります: /bucket/aaa/\n' });
  });

  it('--publish_base_path が URL のパスとして使えない値なら止める', (context) => {
    const stderr = 'エラー: --publish_base_path は、配信する URL のパス（例：/bucket/aaa/）で指定してください: ./\n';
    assert.deepEqual(run(context, ['build', '--publish_base_path', './']), { status: 1, stderr });
    assert.deepEqual(run(context, ['preview', '--directory', '_publish', '--port', '28090', '--publish_base_path', './']), { status: 1, stderr });
  });

  it('local 以外の公開先で --publish_base_path を指定すれば、ビルドの前に止める', (context) => {
    const options = {
      documents_directory: 'documents',
      web_publisher: {
        type: 's3',
        s3: {
          bucket: 'docs-bucket',
          prefix: 'docs/main',
          region: 'ap-northeast-1',
          credentials: { access_key_id: 'access-key-id', secret_access_key: 'secret-access-key' },
        },
      },
    };
    assert.deepEqual(run(context, ['build', '--publish_base_path', '/bucket/aaa/'], JSON.stringify(options)), {
      status: 1,
      stderr: 'エラー: --publish_base_path は local の公開先でだけ指定できます（指定された公開先: s3）\n',
    });
  });

  it('preview で、配信するフォルダがなければ止める', (context) => {
    assert.deepEqual(run(context, ['preview', '--directory', '_publish', '--port', '28090']), {
      status: 1,
      stderr: 'エラー: _publish がありません。先に build を実行してください\n',
    });
  });

  it('options を JSON として読めなければ止める。入力の内容はメッセージに出さない', (context) => {
    const result = run(context, ['build'], '{"documents_directory": "secret-value",');
    assert.deepEqual(result, {
      status: 1,
      stderr: 'エラー: options を JSON として読めません（カンマや引用符の過不足がないか確認してください）\n',
    });
  });

  it('options の形が誤っていれば止める', (context) => {
    assert.deepEqual(run(context, ['build'], JSON.stringify({ web_publisher: { type: 'local' } })), {
      status: 1,
      stderr: 'エラー: options の documents_directory がありません\n',
    });
  });

  it('公開するフォルダがなければ止める', (context) => {
    const options = { documents_directory: 'missing', web_publisher: { type: 'local', local: { output_directory: '_publish' } } };
    assert.deepEqual(run(context, ['build'], JSON.stringify(options)), {
      status: 1,
      stderr: 'エラー: options の documents_directory のフォルダがありません: missing\n',
    });
  });

  it('公開先と知らせる先の options の誤りは、ビルドの前に止める', (context) => {
    const options = {
      documents_directory: 'documents',
      web_publisher: { type: 'local', local: { output_directory: '_publish' } },
      git_service: { type: 'gitlab' },
    };
    assert.deepEqual(run(context, ['build'], JSON.stringify(options)), {
      status: 1,
      stderr: 'エラー: options の git_service.type は次のいずれかにしてください: bitbucket, github\n',
    });
  });
});

/**
 * 一時フォルダ（documents/ を含む）をカレントディレクトリにして実行する
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param argumentList コマンドの引数
 * @param input 標準入力に渡す文字列
 */
function run(
  context: TestContext,
  argumentList: string[],
  input = '',
): {
  status: number | null;
  stderr: string;
}
{
  const repository = createTemporaryDirectory(context);
  writeFiles(repository, { 'documents/index.md': '# トップ\n' });
  const result = spawnSync(process.execPath, [MAIN, ...argumentList], { cwd: repository, input, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}
