---
title: PoC 結果
order: 2
---

# docs-press PoC 結果

[PoC（Proof of Concept：動作確認用の試作）計画](poc-plan.md) の検証項目ごとの結果。段階ごとに追記する。

## 使った版

| パッケージ | 版 | 用途 |
|---|---|---|
| `vitepress` | 1.6.4 | 本体 |
| `vite` | 5.4.21 | `preview`（`vitepress` が使う版と同じ） |
| `vitepress-sidebar` | 1.40.0 | サイドバー |
| `gray-matter` | 4.0.3 | front matter の読み込み（VitePress と `vitepress-sidebar` も使うもの） |
| `zod` | 4.6.7 | options の検証 |
| `mermaid` | 12.2.0 | Mermaid の図の描画（配布ファイル `dist/mermaid.min.js` をそのまま使う） |
| `@terrastruct/d2` | 0.1.33 | D2 の図の描画（配布ファイル `dist/browser/index.js` をそのまま使う） |
| `@aws-sdk/client-s3`、`@aws-sdk/client-cloudfront`、`@aws-sdk/client-sts` | 3.1153.0 | S3 へのアップロード、CloudFront の invalidation、IAM ロールの引き受け |
| `mime` | 4.1.1 | Content-Type（固定した拡張子以外） |
| `p-limit` | 7.3.3 | アップロードの同時実行数の制限 |
| `html-tags` | 5.1.0 | HTML のタグの名前の一覧（§4.6） |
| Node（Node.js） | 24.21.0 | TypeScript をそのまま実行する（型の除去は Node の標準の機能） |

## 4.1 入力と前処理 — 合格

| 基準 | 結果 |
|---|---|
| options の JSON を標準入力から受け取る | 合格。端末から実行してリダイレクトがない場合は、イメージを準備する前に止める |
| `documents_directory` の中身を作業フォルダにコピーしてからビルドする | 合格。作業フォルダは docs-press の中の `.work/documents/`（git 管理しない） |
| `_` と `.` で始まるファイルとフォルダをコピーしない | 合格。`_draft.md`、`_wip/`、途中のフォルダの中の `_private/` も除外される |
| options の形 | 合格。`web_publisher.<type>` の中身は、公開先の実装が検証する |
| 誤った項目を出して終了し、秘密の値を出さない | 合格（下の例）。JSON として読めない場合も、入力の一部を含みうる JSON.parse のメッセージは出さない |

```text
エラー: options の documents_directory が空です
options の documnets は未知の項目です（書き間違いがないか確認してください）

エラー: options の web_publisher.local.output_directory は文字列にしてください
エラー: options の web_publisher.type は次のいずれかにしてください: local
エラー: options を JSON として読めません（カンマや引用符の過不足がないか確認してください）
```

- 検証は zod で行い、メッセージは自作の対応表で日本語にした。zod の issue には入力値が入らない（既定）ので、「項目がない」の判定だけに入力値を使っている。
- **出力先の安全の確認**：出力先の中身は build のたびに消すので、カレントディレクトリ、docs-press、公開するフォルダと重なる場所（同じ、中、上の階層）は指定できないようにした。コンテナの中では docs-press が `/opt/docs-press/app` と `/work/docs-press` の 2 か所に見えるため、パスの文字列ではなく、フォルダの実体（デバイスと i ノードの番号）で比べている。
  - 開発中に、パスの文字列で比べていた版で `output_directory: "docs-press"` を試し、docs-press の中身を消してしまった。この比べ方に直した。

## 4.2 サイドバー — 合格（一部は自作で補った）

`documents/project_documents` で作ったサイドバーは、front matter の規則どおりの並びになった（タイトル、並び順、セクションのリンク、サイトのタイトル「ECシステム 設計書」）。

例外の書き方は `samples/sidebar/` のサンプルで確かめた。

| 書き方 | 結果 |
|---|---|
| YAML が壊れた front matter | 警告を出して front matter なしとして扱う（タイトルはファイル名、order なし） |
| 閉じる `---` がない front matter | 同上。本文として表示する |
| `title: 2026`（数値） | 「2026」と表示する |
| `order: "3"`、`order: true` | 警告を出して order なしとして扱う |
| 同じ order | ファイル名順 |
| title のない `index.md` | セクション名はフォルダ名 |
| `index.md` のないフォルダ | セクションになり、クリックしても開かない |
| 画像だけのフォルダ | セクションにしない |
| 直下の `index.md` に title がない | サイトのタイトルは「Documents」 |

### プラグインで済んだもの

`vitepress-sidebar` の次のオプションで済んだ。

- `useTitleFromFrontmatter`：ページのタイトル（見出しは使わない。ないときはファイル名）
- `useFolderTitleFromIndexFile`：セクション名
- `useFolderLinkFromIndexFile`：セクション名をクリックすると `index.md` を開く。`index.md` はページの一覧に含めない（既定）
- `collapsed: false`：セクションを折りたためるようにし、最初は開いておく
- 空のフォルダ、画像だけのフォルダを除く（既定）

### 自作で補ったもの

| 項目 | プラグインだけの場合 | 補い方 |
|---|---|---|
| 並び順 | `sortMenusByFrontmatterOrder` は `order: "3"` を 3 として扱う。order のないものの位置は 1 つの数値（`frontmatterOrderDefaultValue`）でしか指定できない | `sortMenusByCustomFunction` で、front matter の規則どおりの比較関数を渡した |
| title のない `index.md` のセクション名 | 「index」になる | 作ったサイドバーのセクション名をフォルダ名に戻した |
| 数値の title | `s.replace is not a function` で失敗する | 前処理で、作業フォルダの md の title を文字列にした |
| 壊れた front matter | YAML として読めなくても、`order: 1` のような行を 1 行ずつ拾って使う | 前処理で、作業フォルダの md から取り除いた |
| サイトのタイトル | 対象外 | 直下の `index.md` の title を読んで `title` に設定した |

- 壊れた front matter は、前処理がなくても VitePress 自体がビルドに失敗する（`PLUGIN_ERROR`）。前処理での対応はいずれにしても必要だった。
- `vitepress-sidebar` は `documentRootPath` をカレントディレクトリからの相対パスとして読む。docs-press はカレントディレクトリが導入先のリポジトリのルートなので、作業フォルダへの相対パス（`../opt/docs-press/app/.work/documents`）を渡している。

### 気になった点

- 直下の `index.md` がない場合、トップページ（`/`）がなく 404 になる。必要なら、最初のページを表示するか、前処理でトップページを作る。
- `vitepress-sidebar` の `withSidebar` には、dev でページの追加・削除を反映する仕組み（設定のファイルの更新日時を変えて VitePress に設定を読み直させる）が付いているが、`title`・`order` の変更には反応しない。docs-press は自前で反映するので使っていない（§4.8）。

## 4.3 Mermaid — 合格（自作。vitepress-plugin-mermaid は使わなかった）

| 基準 | 結果 |
|---|---|
| ```` ```mermaid ```` がブラウザで図になる | 合格。`samples/diagrams/mermaid.md` と `documents/project_documents` の図（6 ページ）で確かめた |
| 構文エラーの図は、その位置にエラーを出す | 合格。Mermaid のエラーのメッセージ（行番号と期待するトークン）と図のソースを出し、前後の図とページは表示する |
| ダークモードでも読める | 合格。ダークモードでは Mermaid の `dark` テーマで描き直す。切り替えたときもその場で描き直す |

### vitepress-plugin-mermaid を使わなかった理由

計画どおり `vitepress-plugin-mermaid`（2.0.17）を先に試した。描画、ダークモード、エラーで壊れないことは満たしたが、次の問題があった。

| 問題 | 内容 |
|---|---|
| 図のないページでも Mermaid を読み込む | Mermaid の本体（約 700KB）が全ページ共通の `app.js` に入り、図の種類ごとの約 40 個の chunk も、すべてのページで先読み（`modulepreload`）される |
| ビルドが遅くなる | `documents/project_documents` 相当の小さなサンプルで、約 6 秒から約 22 秒に延びた |
| 保守 | 最後の更新が 2024-09。対応する Mermaid は 10 と 11 で、最新の 12 に対応していない。VitePress の内部のファイル（`app/index.js`）を文字列で書き換えてコンポーネントを登録している |
| 既定の設定 | `securityLevel` が `loose`。構文エラーは Mermaid の爆弾の絵と「Syntax error in text」だけで、どこが誤りか分からない |

D2 でも同じ仕組み（コードブロックを Vue のコンポーネントに置き換え、ブラウザで描画する）が要るので、Mermaid と D2 で共通のコンポーネントを自作した。

### 作ったもの

| ファイル | 内容 |
|---|---|
| `src/markdown/diagram-fence-plugin.ts` | markdown-it のプラグイン。```` ```mermaid ```` と ```` ```d2 ```` を `<MermaidDiagram>`・`<D2Diagram>` に置き換える。図のソースは `encodeURIComponent` して属性に入れる（Mermaid の六角形 `A{{...}}` などを Vue が解釈しないように） |
| `.vitepress/theme/diagrams/diagram-component.ts` | 図のコンポーネント（共通）。描画中の表示、エラーの表示、ダークモードの切り替えとソースの変更での描き直し |
| `.vitepress/theme/diagrams/mermaid-renderer.ts` | Mermaid の読み込みと描画。`securityLevel: "strict"`、`suppressErrorRendering: true`（エラーを例外で受け取る） |
| `.vitepress/theme/diagrams/d2-renderer.ts` | D2.js の読み込みと描画 |
| `.vitepress/theme/index.ts`、`diagram.css` | 標準テーマにコンポーネントを登録する。図とエラーの表示の CSS |

### Mermaid と D2.js の読み込み方

- **図を含むページを開いたときだけ読み込む。** 図のないページでは、どちらも読み込まないことを確かめた（ヘッドレス Chrome で、読み込んだファイルを記録した）。図のないページから D2 のページへ移ったときは、そのときに D2.js だけを読み込む。
- **配布されている 1 ファイル版を、加工せずに出力に置く**（Vite の `?url` で URL だけを受け取り、`<script>` か `import()` で読み込む）。最初は `import("mermaid")` と `import("@terrastruct/d2")` にしたが、Vite が Mermaid とその依存パッケージを解析・圧縮し直すため、ビルドが約 6 秒から約 49 秒に延びた（Mermaid の分が約 43 秒）。配布ファイルをそのまま使う形にして、約 6 秒に戻った。
  - 出力の `assets/` に `mermaid.min.<hash>.js`（約 5.5MB）と `index.<hash>.js`（D2.js、約 8.2MB）が置かれる。D2.js の名前が `index` になるのは配布ファイルの名前のため。
  - CDN（Content Delivery Network）からではなく、自分の出力から読み込む（同じオリジン。版は `package-lock.json` で固定される）。CDN に変えることもできるが、PoC では変えていない。
- dev では、Vite の依存パッケージの事前変換（`optimizeDeps`）が `?url` の配布ファイルまで変換しようとして失敗し、ページを表示できなかった。`optimizeDeps.exclude` に、import に書いた文字列（`?url` を含む）のまま指定して解決した。

### 気になった点

- インラインコードの中の `{{ }}`（`samples/diagrams/mermaid.md` の `` `A{{六角形}}` ``）が消えて表示され、ブラウザに Vue の警告が出る。§4.6（Vue テンプレートの対策）で扱う。
- 図の中の文字は検索の対象にならない（図のソースはコンポーネントの属性に入れているため）。

## 4.4 D2 — 合格（自作）

| 基準 | 結果 |
|---|---|
| ```` ```d2 ```` がブラウザで図になる | 合格。`samples/diagrams/d2.md` と `documents/project_documents` の図（2 ページ。Markdown のラベル、表、`sql_table` を含む）で確かめた |
| D2.js は D2 の図を含むページを開いたときだけ読み込む | 合格（§4.3 の「Mermaid と D2.js の読み込み方」） |
| ELK を指定できる（`vars: { d2-config: { layout-engine: elk } }`） | 合格。D2.js の `compile` が図の中の `d2-config` を読む |
| 構文エラーの図は、その位置にエラーを出す | 合格。D2 のエラー（`index:1:9: maps must be terminated with }` など）と図のソースを出す |

- ダークモードでは、図で `dark-theme-id` を指定していればそれを、なければ D2 の Dark Mauve（200）で描き直す。D2 の `darkThemeID` は OS の設定（`prefers-color-scheme`）で切り替わる SVG を出し、VitePress の切り替えボタンに追従しないため、使っていない。
- 図の中の md への相対リンク（ラベルの Markdown のリンク、`link` 属性）は `.md` を `.html` に書き換える。VitePress が本文のリンクに行う変換は、ブラウザで描画した図には効かないため。`documents/project_documents/architecture.md` の図のリンクで、クリックするとそのページに移ることを確かめた。
- D2.js は同時に 1 つしか処理できないので、描画を順番に実行する。
- D2 の SVG はサニタイズしていない。VitePress は md の中の HTML をそのまま出すので、図だけをサニタイズしても守れる範囲が変わらないため。

## 4.5 日本語の全文検索 — 合格（標準のローカル検索の設定で済んだ。Pagefind には切り替えない）

`samples/search/` のサンプルで、ブラウザの検索ボックスに入力して結果を確かめた（期待する結果は `samples/search/expected-results.md`）。

| 検索語 | 結果 | 基準 |
|---|---|---|
| `在庫引当` | 在庫（在庫引当処理）、用語集 | 「在庫引当」で「在庫引当処理」が見つかる：合格 |
| `引当` | 在庫（在庫引当処理）、用語集 | 複合語の後ろの部分でも見つかる |
| `在庫 キャンセル` | 注文（注文のキャンセル）だけ | 空白で区切った語の AND：合格 |
| `キャンセル　在庫` | 同上 | 全角の空白でも区切れる |
| `在` | 「在」で始まる語を含む節すべて | 1 文字でも前方一致で見つかる |
| `sku`、`ECサイト` | 用語集 | 英字の大文字と小文字、英字と日本語が続く語 |
| `庫引` | なし | 語の境目をまたぐ文字列は見つからない（下の「制約」） |

`documents/project_documents` でも、`在庫`、`引当`、`注文 取消` で該当する節が見つかることを確かめた。

### 設定（`src/search/local-search-options.ts`）

- `miniSearch.options.tokenize`：`Intl.Segmenter("ja", { granularity: "word" })` で語に分け、記号と空白を除く。索引を作るとき（Node）と検索するとき（ブラウザ）の両方で使われる。
- `miniSearch.searchOptions.combineWith: "AND"`：MiniSearch の既定は OR。
- 前方一致（`prefix: true`）は VitePress の既定のまま。

VitePress は `themeConfig` の関数をソースの文字列にしてブラウザに渡すので、`tokenize` の関数はその外の変数や関数を参照できない。

### 制約

- **語の境目をまたぐ文字列では見つからない。** 「在庫引当処理」は「在庫｜引当｜処理」として索引に入るので、「庫引」や「当処」では見つからない。Pagefind のような、2 文字ずつに分ける方式なら見つかる。
- **語の並びは問わない。** 「在庫引当」は「在庫」と「引当」の AND になるので、2 つの語を別々の場所に含む節（サンプルでは用語集）も見つかる。
- 語の区切りは ICU の辞書による。索引は Node、検索語はブラウザの ICU で分けるので、版の違いで区切りが変わると見つからない語が出うる。Chrome では、上の検索語はすべて期待どおりだった。

いずれも、2 文字ずつに分ける方式に `tokenize` を差し替えれば解消できる見込み（標準のローカル検索のまま）。どちらにするかは、実際の文書で使ってみて決めればよい。

### 気になった点

- 検索ボックス、「On this page」、「Next page」などの表示が英語のまま。`themeConfig` の文言の設定で日本語にできる（PoC では未対応）。

## 4.6 Vue テンプレートの対策 — 合格（markdown-it のプラグインを自作）

`documents/samples/vue-template/` のサンプルで確かめた。対策の前は、書き方ごとに 1 ファイルずつ build して記録した。

| 書き方 | 対策の前 | 対策の後 |
|---|---|---|
| 地の文の `{{ orderId }}` | 黙って消える | 書いたとおり |
| 地の文の `{{ 1 + 1 }}` | 黙って `2` になる | 書いたとおり |
| 地の文の閉じていない `{{` | ビルドが失敗する（`Interpolation end sign was not found`） | 書いたとおり |
| 地の文の `<OrderId>`、`<order>` | ビルドが失敗する（`Element is missing end tag`） | 書いたとおり |
| 地の文の `</order>` | ビルドが失敗する（`Invalid end tag`） | 書いたとおり |
| `<OrderId>` だけの行 | ビルドが失敗する | 書いたとおり（段落として出す） |
| インラインコードの `` `{{ orderId }}` `` | 黙って消える | 書いたとおり |
| 見出しの中の `{{ title }}` | 黙って消える | 書いたとおり（右側の目次も） |
| コードブロックの中の `{{ }}` | 書いたとおり（VitePress が `v-pre` を付ける） | 同じ |
| `<br>`、`<strong>`、`<details>` | HTML として表示 | 同じ |

- `src/markdown/escape-vue-template-plugin.ts` が、markdown-it の `text`・`code_inline`・`html_inline`・`html_block` の出力を書き換える。
  - テキストとインラインコードの `{` は文字参照（`&#123;`）にする。Vue は文字参照を補間の始まりとみなさず、ブラウザは `{` と表示する。
  - タグの名前が HTML のタグ（`html-tags` の一覧。小文字だけ）でなければ、`<` を `&lt;` にして文字として出す。
  - `<script>` と `<style>` のブロックは変えない（VitePress がページのスクリプトとスタイルとして取り出すため）。
- ヘッドレス Chrome で、ブラウザのコンソールに Vue の警告が出ないこと（ハイドレーションで表示が変わらないこと）を確かめた。
- md の中で Vue のコンポーネント（`<Badge>` など）は使えなくなった（計画どおり）。
- 気になった点：インラインの SVG の中のタグ（`<path>` など）は HTML のタグの一覧にないので、文字として出る。必要になったら SVG のタグの一覧を足す。

## 4.8 ローカルでの確認 — build、preview、dev は合格（lint は第 1 段階で確認済み）

| コマンド | 結果 |
|---|---|
| `build` | 合格。`documents/project_documents` で約 6 秒（Docker のイメージの準備を含めて約 8 秒） |
| `preview` | 合格。トップ、`/api/`、各ページが 200、存在しないページは 404。Vite の preview を使う（VitePress の `serve` は設定の `outDir` しか配信できないため） |
| `dev` | 合格。下の表のとおり |

`dev` で反映されるかどうか（ヘッドレス Chrome で描画して確かめた）。

| 変更 | 反映 | 仕組み |
|---|---|---|
| md の本文の編集 | される | 作業フォルダに反映し、VitePress の HMR（Hot Module Replacement）で反映される |
| md の追加・削除 | される | サイドバーが変わるので、開発サーバーを作り直す |
| フォルダ（`index.md` を含む）の追加 | される | 同上 |
| `title`・`order` の変更 | される | 同上 |
| サイトのタイトル（直下の `index.md` の title）の変更 | される | 同上 |
| `_` で始まるファイルの追加 | 作業フォルダにコピーされない | |

- 公開するフォルダの変更は Node の `fs.watch`（`recursive`）で受け取り、変わったパスだけを作業フォルダに反映する。反映のあとにサイドバーとサイトのタイトルを作り直して比べ、変わっていれば開発サーバーを作り直す。
- 開いたままのブラウザが、開発サーバーを作り直したあとに自動で読み込み直すかどうかは確かめていない（ヘッドレス Chrome で、変更のたびにページを開き直して確かめた）。

## 4.10 S3 へのアップロードと CloudFront での表示 — 実装済み、実際の公開は未確認

既存の AWS（Amazon Web Services）の環境（バケット、CloudFront）を使えるので、Bitbucket Pipelines（PoC の計画では対象外）と一緒に作った。Pipelines の最初の実行を、この項目の確認にする。使い方は README の「S3 + CloudFront への公開（Bitbucket Pipelines）」。

| ファイル | 内容 |
|---|---|
| `src/web-publisher/s3-publisher.ts`、`s3-publisher-options.ts` | S3 の公開先（振る舞いは下の表） |
| `bitbucket-pipelines-options.ts` | Pipelines の引数と `DOCS_PRESS_*` の変数から options の JSON を作る。Node の組み込みのモジュールだけを使う |
| `publish.sh` | `npm ci` で依存パッケージを入れてから build する |
| `bitbucket-pipelines.yml` | docs-press 自身の Pipelines。lint と、master・PR ごとの公開 |
| `cloudfront/append-index-html.js` | CloudFront Functions。フォルダの URL に `index.html` を付け足す |
| `src/git-service/git-service.ts`、`bitbucket-git-service.ts` | 公開したページの URL を、Bitbucket のコミットのビルドステータスに書き込む（options の `git_service`）。PR の画面から公開したページを開けるようにする |

| 振る舞い | 内容 |
|---|---|
| base | 公開先が VitePress の `base` を決める（`WebPublisher.base`）。`s3` は `/<prefix>/`、`local` は `/`。VitePress の `build(root, { base })` で渡す |
| 認証 | `role_arn` があれば OIDC（OpenID Connect）のトークンで IAM（Identity and Access Management）ロールを引き受ける（STS（Security Token Service）の `AssumeRoleWithWebIdentity`）。なければアクセスキー |
| 環境変数 | SDK（Software Development Kit）を使っている間は、`AWS_*` をプロセスの環境変数から外し、設定ファイルの場所を `/dev/null` にする。クライアントには `ignoreConfiguredEndpointUrls` も指定する |
| アップロード | `assets/` を先に、そのほか（HTML など）を後に、16 件ずつ同時に |
| Content-Type | `.md`、`.txt`、`.html`、`.js`、`.css`、`.json`、`.map` は `charset=utf-8` 付きで固定、`.svg` も固定。それ以外は `mime` |
| Cache-Control | `assets/`（ファイル名にハッシュが付く）は `max-age=31536000, immutable`、それ以外は `no-cache` |
| 古いファイルの削除 | prefix の末尾に `/` を付けて一覧を取得し、今回アップロードしなかったものを削除する |
| invalidation | `cloudfront_distribution_id` があれば `/<prefix>/*` を無効化する。完了は待たない |

### 手元で確かめたこと

AWS の SDK の `send` を偽物に差し替え、`bitbucket-pipelines-options.ts` から build と公開までを、`documents/project_documents` で実行した。

- `--s3-prefix '/docs/press/main/'`（前後の `/` 付き）で、`docs/press/main/` の下に 74 件をアップロードした。HTML の JS、CSS、リンクは `/docs/press/main/...` を指す。
- 先に置いておいた `docs/press/main/old.html` は削除され、`docs/press/main-old/`、`docs/press/preview/pr-1/`、`docs/main/` は残った。
- STS に、ロールの ARN、セッション名 `docs-press`、OIDC のトークンが渡り、S3 と CloudFront は引き受けたロールの認証情報を使った。
- SDK の呼び出しの間は `AWS_ENDPOINT_URL` などが見えず、終わった後は元に戻った。
- 偽の S3 の中身を配信して、ヘッドレス Chrome で、ヘッダー、サイドバー、Mermaid と D2 の図が表示されることを確かめた。
- `cloudfront/append-index-html.js` に URL を渡し、`/docs/press/main/api/` と `/docs/press/main/api` が `/docs/press/main/api/index.html` になることを確かめた。
- options の誤り、変数の不足、`oidc: true` の付け忘れのメッセージに、認証情報の値が出ないことを確かめた。

### 気になった点

- 公開した md を直接開くこと（合格の基準の 2 つ目）は、§4.7（md を出力に含める）の後でないと確かめられない。

## 4.11 ヘッダーのナビゲーション — 合格（サイドバーの木を分けて自作。vitepress-sidebar の複数のサイドバーは使わなかった）

計画は [ヘッダーのナビゲーションの計画](header-navigation-plan.md)。`documents/project_documents` を build と dev で、ヘッドレス Chrome で描画して確かめた。

| 基準 | 結果 |
|---|---|
| ヘッダーの並び | 概要、アーキテクチャ、API、db、glossary、page（今のサイドバーの 1 階層目と同じ） |
| ヘッダーのリンク先 | API は `api/index.html`、db は `db/tables.html`、page は `page/top.html`、ページはそのページ |
| サイドバー | トップページは見出し「ECシステム 設計書」だけ、`overview.html` は見出し「概要」だけ、`api/index.html` と `api/order/create.html` は見出し「API」とその中、`db/tables.html` は見出し「db」とその中 |
| 選択中の表示 | 開いているページが属する項目が選択中になる（`/api/order/create.html` で API、`/db/tables.html` で db、`/overview.html` で概要） |
| 幅 375px | ヘッダーの項目がメニュー（右上のボタン）にまとまり、選ぶとそのページを開く。メニューの中では選択中の項目を強調しない（VitePress の標準の動き） |
| dev | 1 階層目のフォルダの追加と削除、1 階層目のページの `order` の変更が、ヘッダーとサイドバーに反映された（開発サーバーを作り直す） |
| `samples/sidebar/` | build が通る。1 階層目の 11 個がヘッダーに並ぶ |

前と次のページへのリンク（ページの下）は、1 階層目をまたがない。VitePress は、開いているページのサイドバーにあるリンクの並びから前と次を決めるため。

| ページ | 前 | 次 |
|---|---|---|
| トップページ、1 階層目のページ（概要など） | なし | なし |
| `api/index.html` | なし（見出しはリンクではないため） | 注文API |
| `api/order/create.html` | 注文API | 注文の取消 |
| `db/tables.html` | なし | migration |
| `page/checkout.html` | カート画面 | なし |

### 作り方

`src/site/build-navigation.ts` が、`build-sidebar.ts` の作る 1 本のサイドバーの木（並び替えとセクション名の補いが済んだもの）を分けて、`themeConfig.nav` と `themeConfig.sidebar`（パスをキーにした複数のサイドバー）を作る。

| 1 階層目 | サイドバーのキー | ヘッダーのリンク先 | 選択中にする条件（`activeMatch`） |
|---|---|---|---|
| ページ（`overview.md`） | `/overview.md` | `/overview` | `^/overview$` |
| セクション（`api/`） | `/api/` | `index.md`、なければサイドバーの並びで最初のリンク | `^/api/` |
| トップページ | `/index.md` | （ヘッダーには出さない） | |

- VitePress 1.6.4 は、`page.relativePath`（例：`api/order/create.md`）の先頭に `/` を付けたものとキーを前方一致で比べ、`/` の数が多いキーを先に選ぶ（`getSidebar`）。キーを `/overview` にすると `/overview-2.md` にも当たるので、ページは `.md` まで含めたキーにした。トップページも `/` にするとすべてのページに当たるので `/index.md` にした。
- `activeMatch` は、`page.relativePath` の先頭に `/` を付け、末尾の `.md`（`index.md` なら `index.md`）を除いたものと比べられる（`/api/index.md` は `/api/`）。
- セクションのパスは `vitepress-sidebar` の出力にないので、セクションの中のリンク（`/api/common` など）の 1 つ目の部分から読む。
- リンクではない見出しは、`link` と `collapsed` のない `{ text, items }` にした。見出しだけの項目（1 階層目のページ、トップページ）は `items: []` にすると、ほかの見出しと同じ太字で表示される（VitePress の `getSidebarGroups` は、`items` のない項目を見出しのないグループの中に入れるので、`items` を必ず付ける）。タグは `h2` ではなく `p` になる。
- `index.md` のないセクションのリンク先は、計画の「最初のページ」を「並びで最初のリンク」として実装した。入れ子のセクションの `index.md` が最初にあれば、それを開く。

`vitepress-sidebar` の複数のサイドバー（`scanStartPath`・`resolvePath` を並べる方式）を使わなかった理由：1 階層目のページとトップページのサイドバー、ヘッダーの項目は別に作る必要があり、並びの規則（`order`、次に名前）も 1 階層目とフォルダごとの 2 か所にかかるため。木を分けるだけなら、並びの規則は `build-sidebar.ts` の 1 か所に残る。

### 気になった点

- 1 階層目が多いと、ヘッダーがあふれる。`samples/sidebar/`（11 個）では、幅 1400px でも右側の項目と表示の切り替え（ライト・ダーク）が画面の外に出て見えない。VitePress はメニューにまとめるのが幅 768px 未満のときだけなので、1 階層目は 6 個程度までに抑えるか、多いときはまとめる（`items` を持つドロップダウンにする）などの対策が要る。
- 1 階層目のページ（概要など）とトップページでは、サイドバーに見出しが 1 つだけ出る。レイアウトはそろうが、サイドバーの中は空に近い。
- 見出しはリンクではないので、`index.md` のあるセクション（API）の `index.md` へは、サイドバーからは行けず、ヘッダーから行く。

### レイアウトの調整（計画の後に追加）

確かめているときの相談で、次の 2 つを `.vitepress/theme/layout.css` で変えた。幅 1400、1100、800、375px で確かめた。

| 変更 | やり方 |
|---|---|
| ヘッダーの項目を左、検索ボックスを右に置く | 標準では検索ボックスが左にあり、`flex-grow` で項目を右に押している。CSS の `order` で並びを変え、伸びる側を項目にした。幅 768px 未満は、項目がメニューにまとまるので変えない |
| 前と次のページへのリンクを、本文が短いときも画面の下の方に出す | 全体（`.Layout`）が縦の flex で画面の高さ以上になり、本文の領域（`.VPContent`）が残りを埋める。その下の要素を縦の flex でつないで高さを伝え、本文（`.main`）を伸ばした。画面の高さから余白を引く計算（`calc(100vh - …)`）は、幅ごとに余白が違い、ずれるとスクロールが出るので使わなかった |

| 前と次のページへのリンクを、本文が長いときも画面の下に常に出す | リンクの親（`.VPDocFooter`）を `position: sticky; bottom: 0` にし、背景を付けた。`sticky` は親の箱の中でしか効かないので、リンクの要素（`.prev-next`）ではなく、本文の領域（`.content-container`）を親に持つ `.VPDocFooter` に付けた。本文に重なるので、カード（2 行、高さ約 70px）を「Next page migration」のような 1 行のボタンにした（ボタンの高さは約 54px、ボタンの下の余白は 24px、帯の高さは約 91px）。さらに、ページの下があるページでは、標準テーマの本文の下の余白（128px）をなくした（下の「スクロールで動かないようにする」）。幅 768px 未満は画面が狭く本文が隠れる割合が大きいので、標準のまま（本文の最後にだけ出す） |

- 短いページでも余計なスクロールは出ない。リンクの下端は、幅 768px 以上では画面の一番下に来る（下の余白をなくしたため）。幅 768px 未満では、ページの一番下から 96px 上（標準テーマの下の余白）に来る。
- 前と次のページがないページ（1 階層目のページ、トップページ）は、標準どおりページの下を出さない。
- **スクロールで動かないようにする**：標準テーマは本文の下に 128px の余白を持つ（幅 768〜959px は `.VPDoc`、960px 以上は `.content` の `padding-bottom`）。余白があると、スクロールしている間は画面の一番下に貼り付き、本文の最後では余白の分だけ上の本来の位置に戻るので、スクロールに合わせて 128px の範囲で動いて見えた。ページの下があるページ（`:has(.VPDocFooter)`）では、幅 768px 以上で余白をなくし、本来の位置も画面の一番下にした。
- `api/inventory.html` と `db/tables.html`（幅 1400px と 900px）、`api/order/history.html`（短いページ）で、スクロールの位置によらず、リンクの下端が画面の一番下に来ることを測って確かめた。ライトとダークでも確かめた。幅 600px では貼り付かない（標準のまま）。
- VitePress の部品の CSS は scoped なので、親のクラスを足して詳細度を上げて上書きしている。VitePress の版を上げたら、部品のクラス名（`.content-body`、`.content-container`、`.main` など）が変わっていないかを確かめる。

## 4.12 ヘッダーの項目の指定 — 合格（YAML の読み込みに yaml 2.9.1 を追加。ほかは今の木を分ける処理を広げた）

計画は [ヘッダーの項目の指定の計画](navigation-settings-plan.md)。`documents/project_documents` の一時的なコピーに計画の §1 の `_navigation.yaml` を置いて、build、preview、dev で、ヘッドレス Chrome で確かめた。docs-press 自身の `documents/` にも `_navigation.yaml` を置いた（README、設計、サンプルの順）。

| 基準 | 結果 |
|---|---|
| ヘッダーの並びと名前 | はじめに、API、注文API、データベース（指定した順）。`text` を省いた `api` は「API」（`index.md` の `title`） |
| 選択中の表示 | `overview` ははじめに、`api/index`・`api/common` は API、`api/order/create` は注文API だけ（API は選択中にならない）、`db/tables` はデータベース、`glossary`・`page/top` はなし |
| サイドバーの見出し | 上の順に、はじめに、API、API、注文API、データベース、glossary（自動）、page（自動） |
| 誤り | 見つからない、md 以外のファイル、未知のキー、壊れた YAML のそれぞれで、build がスタックトレースなしの 1 つのメッセージで止まる（終了コード 1） |
| 出力 | `_navigation.yaml` と `navigation.yaml` は出力に含まれない |
| dev | `_navigation.yaml` の変更・削除・追加で開発サーバーが作り直され、ヘッダーとサイドバーが変わる。誤った形にするとエラーがログに出て、前の状態のまま表示し続ける。直すと反映される |
| テスト、lint | `npm test`、ESLint、型チェックが通る |

### 作り方

- `src/site/build-navigation.ts` は、1 階層目の項目も指定した項目も、同じ「範囲」（パス、フォルダかページか、名前、木のノード）として扱うようにした。指定した項目は、木の中のすべてのページとセクションの範囲から、パスで探す。入れ子のセクションのパスは、中のリンクの先頭からその階層までの部分で読む。
- サイドバーは、1 階層目の範囲のものを作ってから、指定した範囲のもので上書き・追加する。どの項目にも含まれないページには、1 階層目のサイドバーが選ばれる。
- 範囲が重なるときの選択中の表示は、フォルダの `activeMatch` に、中にあるほかの項目のパスの否定先読みを付けた（`^/api/(?!order/)`）。
- `parse-options.ts` の `parseOptions` に、メッセージの主語（`options`）を変える引数を足し、`_navigation.yaml` の形の検証にも使った。配列が空のときは「が空です」と出すようにした。

### 実装時に決めたこと

- 何番目の項目かは、自分で確かめる誤り（パス）では「items の 2 番目」と 1 から数える。zod で確かめる誤り（形）では、options と同じく `items.1.path` の形（0 から）のまま。
- 同じパスの誤りのメッセージには、末尾の `/` を除いたパスを出す。
- dev の誤りのログは、`log.ts` に足した `logError`（`[docs-press] エラー:`）で出す。
- YAML のパーサーは `yaml`（依存パッケージなし。2026-09-11 公開の 2.9.1 に固定）にした。gray-matter の中の js-yaml 3 は、gray-matter の内部に依存するので使わなかった。

### 気になった点

- 指定したフォルダの外のページ（例：`api/common`）では、1 階層目の自動のサイドバーに、別の項目として指定したフォルダ（`api/order`）も入る。そこからリンクを開くと、サイドバーが `api/order` のものに切り替わる。
- dev の画面は、`--dump-dom` では build と HTML の形が違い、ヘッダーの項目を抜き出せなかった。dev はスクリーンショットで確かめた。
