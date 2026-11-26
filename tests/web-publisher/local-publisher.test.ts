import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { createLocalPublisher } from '../../src/web-publisher/local-publisher.ts';
import { APP_DIRECTORY } from '../../src/work-directory/work-directories.ts';
import { captureLogs } from '../helpers/capture-logs.ts';
import { changeDirectory, createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('createLocalPublisher', () => {
  it('base はルート（/）', (context) => {
    const { documents } = createRepository(context);
    assert.equal(createLocalPublisher({ output_directory: '_publish' }, documents).base, '/');
  });

  it('ビルドの出力を出力先にコピーし、URL は返さない', async (context) => {
    const { repository, documents, artifact } = createRepository(context);
    const logs = captureLogs(context);
    const publisher = createLocalPublisher({ output_directory: '_publish/docs' }, documents);
    assert.equal(await publisher.publish(artifact), null);
    assert.deepEqual(readdirSync(join(repository, '_publish', 'docs'), { recursive: true }).toSorted(), [
      'assets',
      'assets/app.js',
      'index.html',
    ]);
    assert.deepEqual(logs, ['[docs-press] 出力しました: _publish/docs']);
  });

  it('出力先の中身を消してから出力する。フォルダ自体は消さない（preview の配信を続けるため）', async (context) => {
    const { repository, documents, artifact } = createRepository(context);
    writeFiles(repository, { '_publish/old.html': 'old', '_publish/old/page.html': 'old' });
    const before = statSync(join(repository, '_publish')).ino;
    captureLogs(context);
    await createLocalPublisher({ output_directory: '_publish' }, documents).publish(artifact);
    assert.deepEqual(readdirSync(join(repository, '_publish')).toSorted(), ['assets', 'index.html']);
    assert.equal(statSync(join(repository, '_publish')).ino, before);
    assert.equal(readFileSync(join(repository, '_publish', 'index.html'), 'utf8'), '<html></html>');
  });

  it('カレントディレクトリとその上の階層は、出力先に指定できない', (context) => {
    const { documents } = createRepository(context);
    for (const outputDirectory of ['.', '..', '/']) {
      assert.throws(() => createLocalPublisher({ output_directory: outputDirectory }, documents), {
        name: 'DocsPressError',
        message: /^options の web_publisher\.local\.output_directory に、カレントディレクトリやその上の階層は指定できません: /,
      });
    }
  });

  it('公開するフォルダと重なる場所（同じ、上の階層、中の公開する場所）は、出力先に指定できない', (context) => {
    const { repository, documents } = createRepository(context);
    // 上の階層の例として、カレントディレクトリの中に公開するフォルダの親を作る
    writeFiles(repository, { 'content/documents/index.md': '# トップ\n' });
    const nestedDocuments = join(repository, 'content', 'documents');
    for (const [outputDirectory, documentsDirectory] of [
      ['documents', documents],
      ['documents/docs', documents],
      ['content', nestedDocuments],
    ] as const) {
      assert.throws(() => createLocalPublisher({ output_directory: outputDirectory }, documentsDirectory), {
        message: /に、公開するフォルダと重なる場所（同じ、上の階層、中の公開する場所）は指定できません。/,
      });
    }
  });

  it('公開するフォルダの中でも、公開しない場所（名前が「_」か「.」で始まるフォルダの中）には出力できる', async (context) => {
    const { repository, documents, artifact } = createRepository(context);
    captureLogs(context);
    for (const outputDirectory of ['documents/_publish_docs_press', 'documents/.publish', 'documents/api/_publish/docs']) {
      await createLocalPublisher({ output_directory: outputDirectory }, documents).publish(artifact);
      assert.equal(readFileSync(join(repository, outputDirectory, 'index.html'), 'utf8'), '<html></html>');
    }
  });

  it('別のパスに見える同じフォルダ（シンボリックリンク）も、重なるものとして止める', (context) => {
    const { repository, documents } = createRepository(context);
    symlinkSync(documents, join(repository, 'documents-link'));
    assert.throws(() => createLocalPublisher({ output_directory: 'documents-link' }, documents), {
      message: /に、公開するフォルダと重なる場所（同じ、上の階層、中の公開する場所）は指定できません。/,
    });
  });

  it('docs-press と重なる場所は、出力先に指定できない', (context) => {
    const { documents } = createRepository(context);
    for (const outputDirectory of [APP_DIRECTORY, join(APP_DIRECTORY, 'src'), dirname(APP_DIRECTORY)]) {
      assert.throws(() => createLocalPublisher({ output_directory: outputDirectory }, documents), {
        message: /に、docs-press のフォルダと重なる場所（同じ、中、上の階層）は指定できません: /,
      });
    }
  });

  it('公開するフォルダが docs-press の中にあれば、その中の公開しない場所には出力できる（docs-press 自身のリポジトリで実行するとき）', (context) => {
    createRepository(context);
    const documents = join(APP_DIRECTORY, 'documents');
    assert.equal(createLocalPublisher({ output_directory: join(documents, '_publish_docs_press') }, documents).base, '/');
    assert.throws(() => createLocalPublisher({ output_directory: join(documents, 'docs') }, documents), {
      message: /に、公開するフォルダと重なる場所（同じ、上の階層、中の公開する場所）は指定できません。/,
    });
    assert.throws(() => createLocalPublisher({ output_directory: join(APP_DIRECTORY, '_publish') }, documents), {
      message: /に、docs-press のフォルダと重なる場所（同じ、中、上の階層）は指定できません: /,
    });
  });

  it('公開するフォルダが docs-press そのものか、その上の階層なら、docs-press の中の公開しない場所にも出力できない', (context) => {
    createRepository(context);
    for (const [outputDirectory, documents] of [
      [join(APP_DIRECTORY, '.vitepress'), APP_DIRECTORY],
      [join(APP_DIRECTORY, '_publish'), dirname(APP_DIRECTORY)],
    ] as const) {
      assert.throws(() => createLocalPublisher({ output_directory: outputDirectory }, documents), {
        message: /に、docs-press のフォルダと重なる場所（同じ、中、上の階層）は指定できません: /,
      });
    }
  });

  it('フォルダでなくファイルなら止める', (context) => {
    const { repository, documents } = createRepository(context);
    writeFiles(repository, { '_publish': 'file' });
    assert.throws(() => createLocalPublisher({ output_directory: '_publish' }, documents), {
      message: /^options の web_publisher\.local\.output_directory がフォルダではありません: /,
    });
  });

  it('options の形が誤っていれば止める', (context) => {
    const { documents } = createRepository(context);
    assert.throws(() => createLocalPublisher({ output_directory: '_publish', clean: true }, documents), {
      message: 'options の web_publisher.local.clean は未知の項目です（書き間違いがないか確認してください）',
    });
  });
});

/**
 * 導入先のリポジトリ（カレントディレクトリ）と公開するフォルダ、ビルドの出力を作る
 *
 * @param context テストの context（終わりに一時フォルダを消すため）
 */
function createRepository(
  context: TestContext,
): {
  repository: string;
  documents: string;
  artifact: string;
}
{
  const repository = createTemporaryDirectory(context);
  writeFiles(repository, { 'documents/index.md': '# トップ\n' });
  changeDirectory(context, repository);
  const artifact = createTemporaryDirectory(context);
  writeFiles(artifact, { 'index.html': '<html></html>', 'assets/app.js': '' });
  return { repository, documents: join(repository, 'documents'), artifact };
}
