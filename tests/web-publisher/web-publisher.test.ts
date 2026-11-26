import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createWebPublisher } from '../../src/web-publisher/web-publisher.ts';
import { changeDirectory, createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('createWebPublisher', () => {
  it('type に合う公開先を作り、web_publisher.<type> を渡す', (context) => {
    const repository = createTemporaryDirectory(context);
    writeFiles(repository, { 'documents/index.md': '# トップ\n' });
    changeDirectory(context, repository);
    const documents = join(repository, 'documents');

    assert.equal(createWebPublisher({ type: 'local', local: { output_directory: '_publish' } }, documents).base, '/');
    const s3 = {
      bucket: 'docs-bucket',
      prefix: 'docs/main',
      region: 'ap-northeast-1',
      credentials: { access_key_id: 'access-key-id', secret_access_key: 'secret-access-key' },
    };
    assert.equal(createWebPublisher({ type: 's3', s3 }, documents).base, '/docs/main/');
  });

  it('web_publisher.<type> がなければ、その公開先の必須の項目がないものとして止める', () => {
    assert.throws(() => createWebPublisher({ type: 'local' }, '/documents'), {
      name: 'DocsPressError',
      message: 'options の web_publisher.local.output_directory がありません',
    });
  });

  it('対応していない type は止める（Object のプロトタイプの名前も）', () => {
    for (const type of ['ftp', 'toString', 'constructor', '__proto__']) {
      assert.throws(() => createWebPublisher({ type }, '/documents'), {
        name: 'DocsPressError',
        message: 'options の web_publisher.type は次のいずれかにしてください: local, s3',
      });
    }
  });
});
