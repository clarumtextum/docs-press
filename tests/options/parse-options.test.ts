import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as z from 'zod';
import { nonEmptyString, parseOptions } from '../../src/options/parse-options.ts';

const LOCATION = 'web_publisher.example';

const SCHEMA = z.strictObject({
  name: nonEmptyString(),
  count: z.number().optional(),
  enabled: z.boolean().optional(),
  mode: z.enum(['fast', 'slow']).optional(),
  nested: z.strictObject({ secret: nonEmptyString() }).optional(),
});

describe('parseOptions', () => {
  it('正しい値はそのまま返す', () => {
    const data = { name: 'a', count: 1, enabled: true, mode: 'fast', nested: { secret: 's' } };
    assert.deepEqual(parseOptions(SCHEMA, data, LOCATION), data);
  });

  it('必須の項目がない', () => {
    assert.throws(() => parseOptions(SCHEMA, {}, LOCATION), {
      name: 'DocsPressError',
      message: 'options の web_publisher.example.name がありません',
    });
  });

  it('型が違う（型ごとのメッセージ）', () => {
    assert.throws(() => parseOptions(SCHEMA, { name: 1 }, LOCATION), {
      message: 'options の web_publisher.example.name は文字列にしてください',
    });
    assert.throws(() => parseOptions(SCHEMA, { name: 'a', count: '1' }, LOCATION), {
      message: 'options の web_publisher.example.count は数値にしてください',
    });
    assert.throws(() => parseOptions(SCHEMA, { name: 'a', enabled: 'true' }, LOCATION), {
      message: 'options の web_publisher.example.enabled は true か false にしてください',
    });
    assert.throws(() => parseOptions(SCHEMA, { name: 'a', nested: 's' }, LOCATION), {
      message: 'options の web_publisher.example.nested はオブジェクトにしてください',
    });
  });

  it('空の文字列', () => {
    assert.throws(() => parseOptions(SCHEMA, { name: '' }, LOCATION), {
      message: 'options の web_publisher.example.name が空です',
    });
  });

  it('選べる値のどれでもない', () => {
    assert.throws(() => parseOptions(SCHEMA, { name: 'a', mode: 'normal' }, LOCATION), {
      message: 'options の web_publisher.example.mode は次のいずれかにしてください: fast, slow',
    });
  });

  it('未知の項目（入れ子の中も）', () => {
    assert.throws(() => parseOptions(SCHEMA, { name: 'a', nmae: 'b', nested: { secret: 's', extra: 1 } }, LOCATION), {
      message: [
        'options の web_publisher.example.nested.extra は未知の項目です（書き間違いがないか確認してください）',
        'options の web_publisher.example.nmae は未知の項目です（書き間違いがないか確認してください）',
      ].join('\n'),
    });
  });

  it('複数の誤りは 1 行ずつ出す', () => {
    assert.throws(() => parseOptions(SCHEMA, { count: '1' }, LOCATION), {
      message: ['options の web_publisher.example.name がありません', 'options の web_publisher.example.count は数値にしてください'].join(
        '\n',
      ),
    });
  });

  it('location が空ならトップレベルからのパスにする', () => {
    assert.throws(() => parseOptions(SCHEMA, {}, ''), { message: 'options の name がありません' });
    assert.throws(() => parseOptions(SCHEMA, 'text', ''), { message: 'options の （トップレベル） はオブジェクトにしてください' });
  });

  it('メッセージに入力値を含めない（認証情報が入ることがあるため）', () => {
    const secret = 'secret-value-1234';
    assert.throws(
      () => parseOptions(SCHEMA, { name: 'a', count: secret, mode: secret, nested: { secret: 1 }, [secret]: 1 }, LOCATION),
      (error: Error) => {
        // 未知の項目のキーは、書き間違いを見つけるために出す。値は出さない
        assert.equal(error.message.split(secret).length - 1, 1);
        assert.match(error.message, new RegExp(`${secret} は未知の項目です`));
        return true;
      },
    );
  });
});
