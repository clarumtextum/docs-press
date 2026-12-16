---
title: サンプル
order: 2
---

# サンプル

docs-press の表示を確かめるためのサンプル。フォルダごとに、options の `documents_directory` に直接指定しても確かめられる（例：`docs-press/documents/samples/diagrams`）。

| フォルダ | 確かめること |
|---|---|
| [comments](comments/index.md) | 選択したテキストへのコメント、再読み込み後の印の復元、ダウンロード |
| [diagrams](diagrams/index.md) | Mermaid と D2 の描画、構文エラーの表示、図のないページで読み込まないこと（poc-plan.md の §4.3、§4.4） |
| [search](search/index.md) | 日本語の検索（§4.5）。期待する結果は、`search` を直接指定したときのもの（サイト全体で検索すると、ほかのページも見つかる） |
| [source-file-link](source-file-link/index.md) | 公開するフォルダの外のファイルへのリンクを、Bitbucket や GitHub でそのファイルを表示する URL に置き換えること（公開した後に確かめる） |
| [vue-template](vue-template/index.md) | `{{ }}`、行の末尾の `{...}`、タグに見える文字列を、書いたとおりの文字として表示すること（§4.6） |

サイドバーの並びと壊れた front matter の扱いを確かめるサンプルは、ドキュメントのルートとして使う前提なので、`documents` の外の `samples/sidebar/` にある。
