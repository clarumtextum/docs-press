import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePublishBasePathArgument } from '../../src/options/parse-publish-base-path-argument.ts';

describe('parsePublishBasePathArgument', () => {
  it('指定がなければ null', () => {
    assert.equal(parsePublishBasePathArgument(null), null);
  });

  it('先頭と末尾の「/」の有無によらず、同じ形にそろえる', () => {
    for (const value of ['/bucket/aaa/', '/bucket/aaa', 'bucket/aaa/', 'bucket/aaa', '//bucket/aaa//']) {
      assert.equal(parsePublishBasePathArgument(value), '/bucket/aaa/');
    }
  });

  it('「/」はルート', () => {
    assert.equal(parsePublishBasePathArgument('/'), '/');
  });

  it('URL のパスに使える記号は通す', () => {
    assert.equal(parsePublishBasePathArgument('/docs-press_v1.2/~main/'), '/docs-press_v1.2/~main/');
  });

  it('URL のパスとして使えない値は止める', () => {
    for (const value of ['', './', '../aaa', '/aaa/./bbb', '/aaa/../bbb', '/aaa//bbb', 'https://example.com/aaa', '/aaa bbb', '/aaa?b=1', '/aaa#b', '/%61']) {
      assert.throws(() => parsePublishBasePathArgument(value), {
        name: 'DocsPressError',
        message: `--publish_base_path は、配信する URL のパス（例：/bucket/aaa/）で指定してください: ${value === '' ? '（空）' : value}`,
      });
    }
  });
});
