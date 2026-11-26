import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserConfig } from 'vite';
import { restrictServedFilesPlugin, servedDirectories } from '../../src/site/restrict-served-files-plugin.ts';
import { APP_DIRECTORY, WORK_DOCUMENTS_DIRECTORY } from '../../src/work-directory/work-directories.ts';

describe('restrictServedFilesPlugin', () => {
  it('dev にだけ当て、ほかのプラグインの config フックの後で実行する', () => {
    const plugin = restrictServedFilesPlugin();
    assert.equal(plugin.apply, 'serve');
    assert.equal(plugin.enforce, 'post');
  });

  it('server.fs.allow を、追加ではなく置き換える（VitePress が加えたリポジトリのルートを外す）', () => {
    const config: UserConfig = { server: { fs: { allow: ['/work', APP_DIRECTORY] } } };
    runConfigHook(config);
    assert.deepEqual(config.server?.fs?.allow, servedDirectories());
  });

  it('server.fs がない設定にも設定する', () => {
    const config: UserConfig = {};
    runConfigHook(config);
    assert.deepEqual(config.server?.fs?.allow, servedDirectories());
  });
});

describe('servedDirectories', () => {
  it('公開するフォルダのコピー、.vitepress、src、上へたどった node_modules を含む', () => {
    const directories = servedDirectories();
    assert.deepEqual(directories.slice(0, 4), [
      WORK_DOCUMENTS_DIRECTORY,
      `${APP_DIRECTORY}/.vitepress`,
      `${APP_DIRECTORY}/src`,
      `${APP_DIRECTORY}/node_modules`,
    ]);
    assert.equal(directories.at(-1), '/node_modules');
  });

  it('docs-press のフォルダそのものと、その上のフォルダは含まない', () => {
    const directories = servedDirectories();
    assert.ok(!directories.includes(APP_DIRECTORY));
    assert.ok(directories.every((directory) => directory.startsWith(`${APP_DIRECTORY}/`) || directory.endsWith('/node_modules')));
  });
});

/**
 * プラグインの config フックを、Vite と同じく関数として呼ぶ
 *
 * @param config Vite の設定
 */
function runConfigHook(
  config: UserConfig,
): void
{
  const hook = restrictServedFilesPlugin().config;
  assert.ok(typeof hook === 'function');
  hook.call(undefined, config, { command: 'serve', mode: 'development' });
}
