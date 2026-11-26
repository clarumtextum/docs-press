// docs-press のログ（標準エラー出力）を、表示せずに集める。
import type { TestContext } from 'node:test';

/**
 * テストの間の console.error を差し替え、出したメッセージを返す配列に集める。テストの終わりに元に戻る。
 *
 * @param context テストの context（終わりに console.error を元に戻すため）
 */
export function captureLogs(
  context: TestContext,
): string[]
{
  const messages: string[] = [];
  context.mock.method(console, 'error', (...values: unknown[]) => {
    messages.push(values.map(String).join(' '));
  });
  return messages;
}
