// options の JSON の一部を zod のスキーマで検証する。サイトの設定（_settings.yaml）の検証にも使う。
// 誤りは「どの項目が・なぜ」だけのメッセージにし、入力値は出さない（options には認証情報が入ることがあるため）。
import * as z from 'zod';
import { DocsPressError } from '../errors/docs-press-error.ts';

const TYPE_MESSAGES: Record<string, string> = {
  string: 'は文字列にしてください',
  number: 'は数値にしてください',
  boolean: 'は true か false にしてください',
  object: 'はオブジェクトにしてください',
  array: 'は配列にしてください',
};

/**
 * 空でない文字列。options の多くの項目で使う
 */
export function nonEmptyString() {
  return z.string().min(1);
}

/**
 * 省略できる項目。入力では書かなくても null でもよく、検証した後は、値がなければ null にそろえる
 * （検証した後のオブジェクトには、キーが必ずある）
 *
 * @param schema 値があるときの schema
 */
export function optionalValue<Schema extends z.ZodType>(
  schema: Schema,
)
{
  return schema.nullable().default(null);
}

/**
 * options の一部（location の位置の値）を schema で検証して返す。
 *
 * @param schema 検証に使う schema
 * @param data 検証する値
 * @param location エラーメッセージに出す、options の中での位置（例：web_publisher.local）。トップレベルなら空文字列
 * @param source エラーメッセージに出す、検証するものの名前
 * @throws DocsPressError 型が違う、必須の項目がない、未知の項目がある場合
 */
export function parseOptions<Schema extends z.ZodType>(
  schema: Schema,
  data: unknown,
  location: string,
  source = 'options',
): z.infer<Schema>
{
  const result = schema.safeParse(data, { error: issueMessage });
  if (result.success) {
    return result.data;
  }
  throw new DocsPressError(formatIssues(result.error.issues, location, source));
}

/**
 * issue ごとの理由。input（入力値）は「項目がない」かどうかの判定だけに使い、メッセージには含めない
 *
 * @param issue zod が見つけた 1 つの誤り
 */
function issueMessage(
  issue: z.core.$ZodRawIssue,
): string
{
  switch (issue.code) {
    case 'invalid_type':
      if (issue.input === undefined) {
        return 'がありません';
      }
      return TYPE_MESSAGES[issue.expected] ?? 'の型が正しくありません';
    case 'too_small':
      return issue.origin === 'string' || issue.origin === 'array' ? 'が空です' : 'が小さすぎます';
    case 'invalid_value':
      return `は次のいずれかにしてください: ${issue.values.map(String).join(', ')}`;
    default:
      return 'が正しくありません';
  }
}

/**
 * zod が見つけた誤りを、項目の位置と理由を 1 行ずつ並べたメッセージにする。
 *
 * @param issues zod が見つけた誤り
 * @param location options の中での位置（例：web_publisher.local）。トップレベルなら空文字列
 * @param source 検証するものの名前
 */
function formatIssues(
  issues: z.core.$ZodIssue[],
  location: string,
  source: string,
): string
{
  const lines = issues.flatMap((issue) => {
    const parentPath = [...(location ? [location] : []), ...issue.path.map(String)];
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map(
        (key) => `${source} の ${[...parentPath, key].join('.')} は未知の項目です（書き間違いがないか確認してください）`,
      );
    }
    return [`${source} の ${parentPath.join('.') || '（トップレベル）'} ${issue.message}`];
  });
  return lines.join('\n');
}
