import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { orderValue, parseFrontMatterData, readFrontMatterValues, titleValue } from '../../src/front-matter/front-matter-values.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('parseFrontMatterData', () => {
  it('キーと値の front matter', () => {
    assert.deepEqual(parseFrontMatterData('---\ntitle: 注文\norder: 2\n---\n# 本文\n'), { title: '注文', order: 2 });
  });

  it('front matter がなければ空のオブジェクト', () => {
    assert.deepEqual(parseFrontMatterData('# 本文\n'), {});
  });

  it('YAML として壊れていれば null', () => {
    assert.equal(parseFrontMatterData('---\ntitle: [閉じていない\norder: 1\n---\n# 本文\n'), null);
  });

  it('キーと値の形式でなければ null（配列、文字列）', () => {
    assert.equal(parseFrontMatterData('---\n- a\n- b\n---\n# 本文\n'), null);
    assert.equal(parseFrontMatterData('---\ntext\n---\n# 本文\n'), null);
  });
});

describe('titleValue', () => {
  it('文字列はそのまま', () => {
    assert.equal(titleValue('注文 API'), '注文 API');
  });

  it('文字列以外として読まれた値も文字列にする', () => {
    assert.equal(titleValue(2026), '2026');
    assert.equal(titleValue(1.5), '1.5');
    assert.equal(titleValue(true), 'true');
  });

  it('YAML の日付は書いたとおりの形に戻す', () => {
    assert.equal(titleValue(parseFrontMatterData('---\ntitle: 2026-01-01\n---\n')?.['title']), '2026-01-01');
  });

  it('指定がない、または空なら null', () => {
    assert.equal(titleValue(undefined), null);
    assert.equal(titleValue(null), null);
    assert.equal(titleValue(''), null);
    assert.equal(titleValue('  '), null);
  });
});

describe('orderValue', () => {
  it('数値はそのまま', () => {
    assert.equal(orderValue(3), 3);
    assert.equal(orderValue(-1.5), -1.5);
    assert.equal(orderValue(0), 0);
  });

  it('数値でなければ null（文字列の数字、真偽値、無限大、NaN）', () => {
    assert.equal(orderValue('3'), null);
    assert.equal(orderValue(true), null);
    assert.equal(orderValue(Number.POSITIVE_INFINITY), null);
    assert.equal(orderValue(Number.NaN), null);
    assert.equal(orderValue(undefined), null);
  });
});

describe('readFrontMatterValues', () => {
  it('md ファイルの title と order を読む', (context) => {
    const directory = createTemporaryDirectory(context);
    writeFiles(directory, { 'page.md': '---\ntitle: 2026\norder: 1\n---\n# 本文\n' });
    assert.deepEqual(readFrontMatterValues(join(directory, 'page.md')), { title: '2026', order: 1 });
  });

  it('order が数値でなければ order は null', (context) => {
    const directory = createTemporaryDirectory(context);
    writeFiles(directory, { 'page.md': '---\ntitle: ページ\norder: "3"\n---\n' });
    assert.deepEqual(readFrontMatterValues(join(directory, 'page.md')), { title: 'ページ', order: null });
  });

  it('front matter が壊れていれば、どちらも null', (context) => {
    const directory = createTemporaryDirectory(context);
    writeFiles(directory, { 'page.md': '---\ntitle: [閉じていない\norder: 1\n---\n' });
    assert.deepEqual(readFrontMatterValues(join(directory, 'page.md')), { title: null, order: null });
  });
});
