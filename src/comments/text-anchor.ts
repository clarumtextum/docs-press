// コメントを付けた本文の位置を、文字の位置（何文字目か）ではなく、選択した文字列とその前後の文字列で覚える。
// 本文を修正しても、選択した文字列が残っていれば、同じ箇所を見つけられるようにするため。

/**
 * 前後の文字列として覚える長さ（同じ文字列が複数あるときに、どれかを見分けるためのもの）
 */
const CONTEXT_LENGTH = 32;

export interface TextAnchor {
  /**
   * 選択した文字列
   */
  exact: string;
  /**
   * 選択した文字列の直前の文字列
   */
  prefix: string;
  /**
   * 選択した文字列の直後の文字列
   */
  suffix: string;
}

export interface TextOffsets {
  start: number;
  /**
   * 範囲の終わり（この位置の文字は含まない）
   */
  end: number;
}

/**
 * 本文の中の範囲から、位置の情報を作る。範囲の両端の空白は除く。
 *
 * @param text 本文の全体
 * @param offsets 本文の中の範囲
 * @returns 範囲が空白だけなら null
 */
export function createTextAnchor(
  text: string,
  offsets: TextOffsets,
): TextAnchor | null
{
  let { start, end } = offsets;
  while (start < end && isWhitespace(text.charAt(start))) {
    start += 1;
  }
  while (start < end && isWhitespace(text.charAt(end - 1))) {
    end -= 1;
  }
  if (start === end) {
    return null;
  }
  return {
    exact: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: text.slice(end, end + CONTEXT_LENGTH),
  };
}

/**
 * 本文の中から、位置の情報が指す範囲を探す。
 *
 * 選択した文字列が複数あれば、前後の文字列が最も長く一致するものを返す（同じなら先にあるもの）。
 *
 * @param text 本文の全体
 * @param anchor コメントを付けたときに作った位置の情報
 * @returns 選択した文字列が本文にないなら null
 */
export function findTextAnchor(
  text: string,
  anchor: TextAnchor,
): TextOffsets | null
{
  if (anchor.exact === '') {
    return null;
  }
  let best: TextOffsets | null = null;
  let bestScore = -1;
  for (let start = text.indexOf(anchor.exact); start !== -1; start = text.indexOf(anchor.exact, start + 1)) {
    const end = start + anchor.exact.length;
    const score = commonSuffixLength(text.slice(0, start), anchor.prefix) + commonPrefixLength(text.slice(end), anchor.suffix);
    if (score > bestScore) {
      best = { start, end };
      bestScore = score;
    }
  }
  return best;
}

/**
 * 1 文字が空白（改行を含む）かを確かめる。
 *
 * @param character 確かめる 1 文字
 */
function isWhitespace(
  character: string,
): boolean
{
  return /\s/u.test(character);
}

/**
 * 2 つの文字列の、先頭から一致する文字の数を返す。
 *
 * @param left 比べる文字列
 * @param right 比べるもう一方の文字列
 */
function commonPrefixLength(
  left: string,
  right: string,
): number
{
  const limit = Math.min(left.length, right.length);
  let length = 0;
  while (length < limit && left.charAt(length) === right.charAt(length)) {
    length += 1;
  }
  return length;
}

/**
 * 2 つの文字列の、末尾から一致する文字の数を返す。
 *
 * @param left 比べる文字列
 * @param right 比べるもう一方の文字列
 */
function commonSuffixLength(
  left: string,
  right: string,
): number
{
  const limit = Math.min(left.length, right.length);
  let length = 0;
  while (length < limit && left.charAt(left.length - 1 - length) === right.charAt(right.length - 1 - length)) {
    length += 1;
  }
  return length;
}
