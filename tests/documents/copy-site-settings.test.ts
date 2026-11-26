import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { copySiteSettings } from '../../src/documents/copy-site-settings.ts';
import { createTemporaryDirectory, writeFiles } from '../helpers/temporary-directory.ts';

describe('copySiteSettings', () => {
  it('_settings.yaml をコピーし、なくなったらコピー先を消す', (context) => {
    const documents = createTemporaryDirectory(context);
    const target = join(createTemporaryDirectory(context), 'work', 'settings.yaml');
    writeFiles(documents, { '_settings.yaml': 'outline:\n  deepest_heading_level: 3\n' });

    copySiteSettings(documents, target);
    assert.equal(readFileSync(target, 'utf8'), 'outline:\n  deepest_heading_level: 3\n');

    rmSync(join(documents, '_settings.yaml'));
    copySiteSettings(documents, target);
    assert.equal(existsSync(target), false);
  });
});
