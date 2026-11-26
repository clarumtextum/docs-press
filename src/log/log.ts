// docs-press の進み具合と警告を表示する。標準出力は使わず、すべて標準エラー出力に出す。

/**
 * 進み具合などの知らせを、標準エラー出力に出す。
 *
 * @param message 出すメッセージ
 */
export function logInfo(
  message: string,
): void
{
  console.error(`[docs-press] ${message}`);
}

/**
 * 警告を、標準エラー出力に出す。
 *
 * @param message 出すメッセージ
 */
export function logWarning(
  message: string,
): void
{
  console.error(`[docs-press] 警告: ${message}`);
}

/**
 * エラーを、標準エラー出力に出す。
 *
 * @param message 出すメッセージ
 */
export function logError(
  message: string,
): void
{
  console.error(`[docs-press] エラー: ${message}`);
}
