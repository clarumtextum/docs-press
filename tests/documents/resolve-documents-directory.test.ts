import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { resolveDocumentsDirectory } from '../../src/documents/resolve-documents-directory.ts';
import { changeDirectory, createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('resolveDocumentsDirectory', () => {
  it('カレントディレクトリからの相対パスを絶対パスにする', (context) => {
    const repository = createTemporaryDirectory(context);
    writeFiles(repository, { 'documents/index.md': '# トップ\n' });
    changeDirectory(context, repository);
    assert.equal(resolveDocumentsDirectory('documents'), join(repository, 'documents'));
    assert.equal(resolveDocumentsDirectory('./documents/'), join(repository, 'documents'));
  });

  it('フォルダがなければ止める', (context) => {
    changeDirectory(context, createTemporaryDirectory(context));
    assert.throws(() => resolveDocumentsDirectory('documents'), {
      name: 'DocsPressError',
      message: 'options の documents_directory のフォルダがありません: documents',
    });
  });

  it('フォルダでなくファイルなら止める', (context) => {
    const repository = createTemporaryDirectory(context);
    writeFiles(repository, { 'documents.md': '# トップ\n' });
    changeDirectory(context, repository);
    assert.throws(() => resolveDocumentsDirectory('documents.md'), { name: 'DocsPressError' });
  });
});
