// npm-audit-check.ts は、標準入力と引数を読んで結果を出すスクリプトなので、別のプロセスとして実行して確かめる。
// npm audit は実行せず、その結果（--json）を標準入力で渡す。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { APP_DIRECTORY } from '../src/work-directory/work-directories.ts';
import { createTemporaryDirectory, writeFiles } from './helpers/temporary-directory.ts';

const SCRIPT = join(APP_DIRECTORY, 'npm-audit-check.ts');

const ESBUILD_ADVISORY = {
  source: 1102341,
  name: 'esbuild',
  severity: 'moderate',
  title: 'esbuild enables any website to send any requests to the development server and read the response',
  url: 'https://github.com/advisories/GHSA-67mh-4wv8-2f99',
  range: '<=0.24.2',
};

const SPRINTF_ADVISORY = {
  source: 1241202,
  name: 'sprintf-js',
  severity: 'low',
  title: 'sprintf-js vulnerable to denial of service through unbounded precision specifiers',
  url: 'https://github.com/advisories/GHSA-hp3w-g68c-fv3c',
  range: '<=1.1.3',
};

/**
 * esbuild の指摘と、それを経由して影響を受ける vite（via が文字列）
 */
const REPORT = {
  auditReportVersion: 2,
  vulnerabilities: {
    esbuild: { name: 'esbuild', severity: 'moderate', via: [ESBUILD_ADVISORY] },
    vite: { name: 'vite', severity: 'moderate', via: ['esbuild'] },
  },
};

const ESBUILD_ALLOWED = { id: 'GHSA-67mh-4wv8-2f99', package: 'esbuild', reason: '開発サーバーは使わない' };

describe('npm-audit-check.ts', () => {
  it('指摘がすべて例外のリストにあれば成功する。via が文字列の間接的な影響は数えない', (context) => {
    const result = run(context, REPORT, [ESBUILD_ALLOWED]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1 件のほかに、指摘はありません/);
  });

  it('指摘がなく、例外もなければ成功する', (context) => {
    const result = run(context, { auditReportVersion: 2, vulnerabilities: {} }, []);
    assert.equal(result.status, 0, result.stderr);
  });

  it('例外のリストにない指摘は、重要度が low でも失敗にする', (context) => {
    const report = {
      vulnerabilities: { ...REPORT.vulnerabilities, 'sprintf-js': { name: 'sprintf-js', severity: 'low', via: [SPRINTF_ADVISORY] } },
    };
    const result = run(context, report, [ESBUILD_ALLOWED]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /指摘: \[low\] sprintf-js GHSA-hp3w-g68c-fv3c/);
    assert.doesNotMatch(result.stderr, /GHSA-67mh-4wv8-2f99/);
  });

  it('ID が同じでもパッケージが違えば、例外にしない', (context) => {
    const result = run(context, REPORT, [{ ...ESBUILD_ALLOWED, package: 'vite' }]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /指摘: \[moderate\] esbuild GHSA-67mh-4wv8-2f99/);
    assert.match(result.stderr, /指摘されなくなった例外.*vite GHSA-67mh-4wv8-2f99/);
  });

  it('指摘されなくなった例外は失敗にする', (context) => {
    const sprintfAllowed = { id: 'GHSA-hp3w-g68c-fv3c', package: 'sprintf-js', reason: 'CLI だけで使う' };
    const result = run(context, REPORT, [ESBUILD_ALLOWED, sprintfAllowed]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /指摘されなくなった例外（例外のリストから消してください）: sprintf-js GHSA-hp3w-g68c-fv3c/);
  });

  it('npm audit が失敗した結果（error）は失敗にする', (context) => {
    const result = run(context, { error: { code: 'ENOTFOUND', summary: 'request failed' } }, []);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /npm audit の結果を読めません/);
  });

  it('JSON でない入力は失敗にする', (context) => {
    const result = run(context, 'npm error code ENOTFOUND', []);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /npm audit の結果 を JSON として読めません/);
  });

  it('例外の項目に reason がなければ失敗にする', (context) => {
    const result = run(context, REPORT, [{ id: 'GHSA-67mh-4wv8-2f99', package: 'esbuild', reason: '' }]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /id、package、reason を文字列で書いてください/);
  });

  it('例外に同じ ID が複数あれば失敗にする', (context) => {
    const result = run(context, REPORT, [ESBUILD_ALLOWED, ESBUILD_ALLOWED]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /同じ ID が複数あります: GHSA-67mh-4wv8-2f99/);
  });

  it('--allowlist がなければ失敗にする', () => {
    const result = spawnSync(process.execPath, [SCRIPT], { input: JSON.stringify(REPORT), encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--allowlist/);
  });

  it('docs-press の例外のリストは、形式が正しい', () => {
    // 中身（どの advisory を例外にするか）は Pipelines の Audit の step で確かめる。ここでは形式だけを確かめる
    const allowlist = join(APP_DIRECTORY, 'npm-audit-allowlist.json');
    const result = spawnSync(process.execPath, [SCRIPT, '--allowlist', allowlist], {
      input: JSON.stringify({ vulnerabilities: {} }),
      encoding: 'utf8',
    });
    assert.doesNotMatch(result.stderr, /文字列で書いてください|同じ ID|JSON として読めません|配列にしてください/);
  });
});

/**
 * 例外のリストを一時フォルダに書き、npm audit の結果を標準入力に渡してスクリプトを動かす。
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param report npm audit --json の出力の代わり。文字列ならそのまま標準入力に渡す
 * @param allowlist 例外のリストの JSON に書く値
 */
function run(
  context: TestContext,
  report: unknown,
  allowlist: unknown,
): {
  status: number | null;
  stdout: string;
  stderr: string;
}
{
  const directory = createTemporaryDirectory(context);
  writeFiles(directory, { 'allowlist.json': JSON.stringify(allowlist) });
  const input = typeof report === 'string' ? report : JSON.stringify(report);
  const result = spawnSync(process.execPath, [SCRIPT, '--allowlist', join(directory, 'allowlist.json')], { input, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
