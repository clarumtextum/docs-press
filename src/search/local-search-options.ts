// VitePress の標準のローカル検索（MiniSearch）の設定。日本語を語に分けて索引を作り、空白で区切った語を AND で検索する。
import type { DefaultTheme } from 'vitepress';

/**
 * - 索引を作るときと検索するときの両方で、tokenizeJapanese で語に分ける。
 * - 検索語は前方一致にする（VitePress の既定）。「引当」で「引当処理」の語も見つかる。
 * - 空白で区切った語（と、1 つの語から分けた語）は、すべてを含むものだけを結果にする（MiniSearch の既定は OR）。
 */
export const LOCAL_SEARCH_OPTIONS: DefaultTheme.LocalSearchOptions = {
  miniSearch: {
    options: { tokenize: tokenizeJapanese },
    searchOptions: { combineWith: 'AND' },
  },
};

/**
 * 文字列を語に分ける。語の区切りは Intl.Segmenter（ICU の辞書）に任せ、記号と空白は語に含めない。
 *
 * MiniSearch の既定は空白と記号で区切るだけなので、日本語の文は 1 つの長い語になり、文の途中の語で見つからない。
 *
 * Notes: VitePress はこの関数を文字列にしてブラウザに渡す（themeConfig の関数は、ソースの文字列として埋め込まれる）。
 * そのため、この関数の外の変数や関数を参照しないこと。
 *
 * @param text 分ける文字列
 */
export function tokenizeJapanese(
  text: string,
): string[]
{
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
  return Array.from(segmenter.segment(text))
    .filter((segment) => segment.isWordLike)
    .map((segment) => segment.segment);
}
