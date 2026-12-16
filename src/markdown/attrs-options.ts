// VitePress の markdown.attrs の設定。VitePress は markdown-it-attrs を既定で入れており、行の末尾の `{...}` を
// 直前の要素の HTML の属性として読む。そのままでは `{...}` の文字が消え（`項目 {...}` は `<p css-module=".">`）、
// 属性として成り立たないもの（`{1 + 1}` は同じ名前の属性が 2 つになる）ではビルドが失敗する。
// 書いたとおりの文字として出すため、markdown-it-attrs を使わない。md で `{.class}` や `{#id}` を付ける書き方はできなくなる。
import type { MarkdownOptions } from 'vitepress';

/**
 * markdown-it-attrs を使わない
 */
export const ATTRS_OPTIONS: MarkdownOptions['attrs'] = { disable: true };
