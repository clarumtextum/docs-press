/**
 * 利用者が直せる誤り（options の誤り、出力先として使えないパスなど）を表すエラー。
 * main.ts はこのエラーをスタックトレースなしの 1 つのメッセージとして表示する。
 */
export class DocsPressError extends Error {
  override name = 'DocsPressError';
}
