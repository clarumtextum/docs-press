// 本文の DOM と、「本文の文字列の何文字目か」の間を変換する。
import type { TextOffsets } from '../../../src/comments/text-anchor.ts';

/**
 * 本文の文字列に含めない要素（図、見出しの横の「#」、コードブロックの言語名など）。
 * 図は描画の前後で文字列が変わるので、含めると位置の情報がずれる
 */
const EXCLUDED_TEXT_SELECTORS = [
  'svg',
  'script',
  'style',
  '.header-anchor',
  '.lang',
  '.diagram',
  '.diagram-error',
];

interface TextSegment {
  node: Text;
  /**
   * 本文の文字列の中での、このテキストノードの始まりの位置
   */
  start: number;
}

export interface ContentText {
  text: string;
  segments: TextSegment[];
}

/**
 * 本文の要素から、コメントの対象にするテキストをつないだ文字列と、各テキストノードの位置を読む。
 *
 * @param root 本文の要素
 */
export function readContentText(
  root: Element,
): ContentText
{
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(EXCLUDED_TEXT_SELECTORS.join(', ')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const segments: TextSegment[] = [];
  let text = '';
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    // SHOW_TEXT で絞っているので、テキストノード以外は来ない（型を絞るために確かめる）
    if (node instanceof Text) {
      segments.push({ node, start: text.length });
      text += node.data;
    }
  }
  return { text, segments };
}

/**
 * 選択の範囲を、本文の文字列の中の範囲にする。
 *
 * 範囲の端が要素の境界にあっても（段落をトリプルクリックしたときなど）、実際に範囲に含まれる文字だけを見る。
 *
 * @param content readContentText で読んだ本文の文字列
 * @param range 選択の範囲
 * @returns 範囲に本文の文字が含まれないなら null
 */
export function rangeToOffsets(
  content: ContentText,
  range: Range,
): TextOffsets | null
{
  let offsets: TextOffsets | null = null;
  for (const { node, start } of content.segments) {
    if (!range.intersectsNode(node)) {
      continue;
    }
    const localStart = node === range.startContainer ? range.startOffset : 0;
    const localEnd = node === range.endContainer ? range.endOffset : node.length;
    if (localStart < localEnd) {
      offsets = { start: offsets === null ? start + localStart : offsets.start, end: start + localEnd };
    }
  }
  return offsets;
}

/**
 * 本文の文字列の中の範囲を、DOM の Range にする。
 *
 * @param content readContentText で読んだ本文の文字列
 * @param offsets 本文の文字列の中の範囲
 * @returns 位置が本文の文字列の外なら null
 */
export function offsetsToRange(
  content: ContentText,
  offsets: TextOffsets,
): Range | null
{
  const startSegment = content.segments.find(({ node, start }) => offsets.start >= start && offsets.start < start + node.length) ?? null;
  const endSegment = content.segments.find(({ node, start }) => offsets.end > start && offsets.end <= start + node.length) ?? null;
  if (startSegment === null || endSegment === null) {
    return null;
  }
  const range = document.createRange();
  range.setStart(startSegment.node, offsets.start - startSegment.start);
  range.setEnd(endSegment.node, offsets.end - endSegment.start);
  return range;
}
