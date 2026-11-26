import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readSiteTitle } from '../../src/site/read-site-title.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('readSiteTitle', () => {
  it('直下の index.md の title', (context) => {
    const directory = createTemporaryDirectory(context);
    writeFiles(directory, { 'index.md': '---\ntitle: 注文システム\n---\n# トップ\n' });
    assert.equal(readSiteTitle(directory), '注文システム');
  });

  it('index.md がない、または title がなければ「Documents」', (context) => {
    const withoutIndex = createTemporaryDirectory(context);
    writeFiles(withoutIndex, { 'api/index.md': '---\ntitle: API\n---\n' });
    assert.equal(readSiteTitle(withoutIndex), 'Documents');

    const withoutTitle = createTemporaryDirectory(context);
    writeFiles(withoutTitle, { 'index.md': '# トップ\n' });
    assert.equal(readSiteTitle(withoutTitle), 'Documents');
  });
});
