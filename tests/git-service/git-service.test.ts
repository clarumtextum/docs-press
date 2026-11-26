import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGitService } from '../../src/git-service/git-service.ts';

describe('createGitService', () => {
  it('git_service がなければ null', () => {
    assert.equal(createGitService(null), null);
  });

  it('type に合う知らせる先を作り、git_service.<type> を検証する', () => {
    const bitbucket = { repository: 'workspace/repository', commit: 'abc123', access_token: 'token' };
    assert.equal(typeof createGitService({ type: 'bitbucket', bitbucket })?.reportPublishedUrl, 'function');
    assert.throws(() => createGitService({ type: 'bitbucket' }), {
      name: 'DocsPressError',
      message: [
        'options の git_service.bitbucket.repository がありません',
        'options の git_service.bitbucket.commit がありません',
      ].join('\n'),
    });
    const github = { repository: 'owner/repository', commit: 'abc123', access_token: 'token' };
    assert.equal(typeof createGitService({ type: 'github', github })?.reportPublishedUrl, 'function');
    assert.throws(() => createGitService({ type: 'github' }), {
      name: 'DocsPressError',
      message: /^options の git_service\.github\.repository がありません/,
    });
  });

  it('対応していない type は止める（Object のプロトタイプの名前も）', () => {
    for (const type of ['gitlab', 'toString', 'hasOwnProperty']) {
      assert.throws(() => createGitService({ type }), {
        name: 'DocsPressError',
        message: 'options の git_service.type は次のいずれかにしてください: bitbucket, github',
      });
    }
  });
});
