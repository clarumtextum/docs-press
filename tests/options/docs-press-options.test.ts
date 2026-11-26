import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { docsPressOptionsSchema } from '../../src/options/docs-press-options.ts';
import { parseOptions } from '../../src/options/parse-options.ts';

describe('docsPressOptionsSchema', () => {
  it('git_service は省略できる（null も同じ）。検証した後は null', () => {
    const options = { documents_directory: 'documents', web_publisher: { type: 'local' } };
    assert.deepEqual(parseOptions(docsPressOptionsSchema, options, ''), { ...options, git_service: null });
    assert.deepEqual(parseOptions(docsPressOptionsSchema, { ...options, git_service: null }, ''), { ...options, git_service: null });
  });

  it('web_publisher と git_service の type 以外の中身は、各実装が検証するので、そのまま残す', () => {
    const options = {
      documents_directory: 'documents',
      web_publisher: { type: 'local', local: { output_directory: '_publish' } },
      git_service: { type: 'bitbucket', bitbucket: { repository: 'workspace/repository' } },
    };
    assert.deepEqual(parseOptions(docsPressOptionsSchema, options, ''), options);
  });

  it('必須の項目がない', () => {
    assert.throws(() => parseOptions(docsPressOptionsSchema, { web_publisher: {} }, ''), {
      message: ['options の documents_directory がありません', 'options の web_publisher.type がありません'].join('\n'),
    });
  });

  it('トップレベルの未知の項目', () => {
    const options = { documents_directory: 'documents', web_publisher: { type: 'local' }, document_directory: 'docs' };
    assert.throws(() => parseOptions(docsPressOptionsSchema, options, ''), {
      message: 'options の document_directory は未知の項目です（書き間違いがないか確認してください）',
    });
  });
});
