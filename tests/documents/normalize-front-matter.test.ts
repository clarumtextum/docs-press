import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { normalizeFrontMatter } from '../../src/documents/normalize-front-matter.ts';
import { parseFrontMatterData } from '../../src/front-matter/front-matter-values.ts';
import { captureLogs } from '../helpers/capture-logs.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

const DISPLAY_PATH = 'documents/page.md';

describe('normalizeFrontMatter', () => {
  it('正しい front matter と、front matter のない md は変えない', (context) => {
    for (const text of ['---\ntitle: 注文\norder: 1\n---\n# 本文\n', '# 本文\n']) {
      const { content, logs } = normalize(context, text);
      assert.equal(content, text);
      assert.deepEqual(logs, []);
    }
  });

  it('YAML として壊れていれば、警告を出して front matter を取り除く', (context) => {
    const { content, logs } = normalize(context, '---\ntitle: [閉じていない\norder: 1\n---\n# 本文\n');
    assert.equal(content, '# 本文\n');
    assert.deepEqual(logs, [
      `[docs-press] 警告: ${DISPLAY_PATH}: front matter を YAML のキーと値として読めないため、front matter なしとして扱います`,
    ]);
  });

  it('キーと値の形式でなければ、警告を出して front matter を取り除く', (context) => {
    const { content, logs } = normalize(context, '---\n- a\n- b\n...\n# 本文\n');
    assert.equal(content, '# 本文\n');
    assert.equal(logs.length, 1);
  });

  it('閉じる行がなく読めなければ、先頭に空行を足して本文として表示する', (context) => {
    const { content, logs } = normalize(context, '---\ntitle: [閉じていない\n\n# 本文\n');
    assert.equal(content, '\n---\ntitle: [閉じていない\n\n# 本文\n');
    assert.equal(logs.length, 1);
  });

  it('文字列以外の title は、文字列にして書き直す', (context) => {
    const { content, logs } = normalize(context, '---\ntitle: 2026\norder: 1\n---\n# 本文\n');
    assert.deepEqual(parseFrontMatterData(content), { title: '2026', order: 1 });
    assert.match(content, /# 本文\n$/);
    assert.deepEqual(logs, []);
  });

  it('order が数値でなければ、警告だけ出す（md は変えない）', (context) => {
    const text = '---\ntitle: ページ\norder: "3"\n---\n# 本文\n';
    const { content, logs } = normalize(context, text);
    assert.equal(content, text);
    assert.deepEqual(logs, [`[docs-press] 警告: ${DISPLAY_PATH}: order が数値ではないため無視します`]);
  });

  it('BOM（Byte Order Mark）の付いた md も front matter として扱う', (context) => {
    const { content, logs } = normalize(context, '﻿---\ntitle: [閉じていない\n---\n# 本文\n');
    assert.equal(content, '# 本文\n');
    assert.equal(logs.length, 1);
  });

  it('改行が CRLF の md', (context) => {
    const { content } = normalize(context, '---\r\ntitle: [閉じていない\r\n---\r\n# 本文\r\n');
    assert.equal(content, '# 本文\r\n');
  });
});

/**
 * md を一時フォルダに書いて直し、直したあとの中身と、出した警告を返す
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 * @param text md の中身
 */
function normalize(
  context: TestContext,
  text: string,
): {
  content: string;
  logs: string[];
}
{
  const directory = createTemporaryDirectory(context);
  writeFiles(directory, { 'page.md': text });
  const filePath = join(directory, 'page.md');
  const logs = captureLogs(context);
  normalizeFrontMatter(filePath, DISPLAY_PATH);
  return { content: readFileSync(filePath, 'utf8'), logs };
}
