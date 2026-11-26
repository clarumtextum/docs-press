---
title: PoC 計画
order: 1
---

# docs-press PoC 計画

## 1. 目的

リポジトリの中の Markdown の文書を、ブラウザで読めるサイトにして公開するツール（docs-press）を、VitePress をもとに作れるかを確かめる。PoC（Proof of Concept：動作確認用の試作）の結果をもとに、本格的に作るかを判断する。

### 1.1 背景

- docs-press は、自分とチームの開発体験をよくするために作るツールである。
- これまで Google Drive の上（主にスプレッドシート）で保守していたドキュメントを、Git のリポジトリでソースコードと同じ場所に置く。ソースコードと一緒に読み書きできるので、AIを活用しやすくなる。
- そのためには、必要な人が簡単に読める状態を作る必要がある。
  - 必要な人とは、エンジニアやマネージャーなど。
  - マネージャーは Git のリポジトリを手元に持っていないことが多いので、ブラウザで読めることが必要になると考えた。

### 1.2 置き場所の制約

- 社内のドキュメントを、他社がホスティングするサービス（GitBook、Confluence、Read the Docs など）に置くのは、ハードルが高い。大きな抵抗を受けると見込まれる。
- 一方、自社の AWS の S3 に置き、CloudFront で公開する形には実績があり、提案が通りやすいと推測した。
- そこで、**S3 に置ける静的なサイトを作るツール**の中から選ぶ。

### 1.3 比べた候補

| 候補 | 置き場所 | 結果 |
|---|---|---|
| GitBook、Confluence、Read the Docs などのサービス | 他社のサーバー | 外す（§1.2） |
| MkDocs（Material for MkDocs） | 自社の S3 | 対抗（§1.4） |
| Docusaurus | 自社の S3 | 外す（§1.4） |
| VitePress | 自社の S3 | 採用（§1.4） |

### 1.4 静的なサイトを作るツールの比較

| 観点 | VitePress | MkDocs（Material for MkDocs） | Docusaurus |
|---|---|---|---|
| 標準テーマの見た目 | ◎ ヘッダー、サイドバー、右側の目次が、文書を読むのに向いている | ○ 完成度は高いが、VitePress のほうが合っていると感じた | ○ |
| 外部サービスを使わない全文検索 | ◎ 標準で付いている | ◎ 標準で付いている（日本語に対応） | △ 標準は Algolia という SaaS（Software as a Service） |
| Mermaid の図 | ○ ブラウザで描画するコンポーネントを足す | ◎ 標準で使える | ○ 公式のテーマを足す |
| D2 の図 | ○ ブラウザで描画するコンポーネントを足す | ○ プラグインを足す（D2 の CLI（Command Line Interface）が要る） | 未確認 |
| 言語 | ◎ TypeScript だけで作れる | △ ビルドもプラグインも Python。画面の機能（JavaScript）と合わせて 2 つの言語になる | ◎ TypeScript（React） |
| ビルドとローカルでの確認 | ◎ 軽く、速い | ○ | △ VitePress より重い |
| md の解釈 | △ Vue のテンプレートとして解釈するため、地の文の `{{ }}` やタグに見える文字列で表示が壊れる。設定（§4.6）で吸収できる見込み | ◎ 問題なし | △ 既定では MDX（Markdown に JSX を書ける形式）として解釈するため、`{` や `<` で表示が壊れることがある |
| 自作が要る量 | 基準 | ○ 大きく変わらない見込み。S3 への公開、CI（Continuous Integration）との連携、ブラウザで動く独自の機能は、どちらでも自作が要る。減るのは、図の表示と §4.6 の対策くらい | — |
| 結果 | **採用** | 対抗 | 外す |

### 1.5 VitePress にした理由

- いちばん有力な対抗は MkDocs だった。実装の量は大きく変わらない見込みなので、見た目と、TypeScript だけで作れることを優先して VitePress にした。
- Docusaurus は、外部サービスを使わない全文検索が標準にないため外した。

## 2. 方針

| 項目 | 方針 |
|---|---|
| 実行環境 | Docker。`docker_run.sh` で実行し、導入先に Node を入れなくてよいようにする |
| 導入の形 | 導入先のリポジトリに submodule として追加する（確認用の導入先のリポジトリに `docs-press/` として追加済み） |
| 入力 | options の JSON を標準入力から受け取る。**認証情報も JSON で明示的に渡し、`AWS_*` などの環境変数には頼らない** |
| ライブラリ | 自作より既存のライブラリを優先する |

### 2.1 コーディングの方針

- **関数ベースで書く。** 1 ファイルは 1 つの責務にする。
- **ファイルの中は「概要 → 詳細」の順に書く。** `export` する関数（呼ぶ側）を上に、`export` しない関数（呼ばれる側）を下に置く。
- **トップレベルの関数は `function` 宣言で書く。** `const foo = () => {}` は巻き上げ（hoisting）されないため、下で定義した関数を上から呼べなくなる。引数として渡すコールバックはアロー関数でよい。
- 差し替えが必要なもの（公開先のローカルと S3 など）は、interface と、それを満たすオブジェクトを返す関数で表す。
- ファイル名・関数名・変数名・CSS の class は略さない（例：`nav` ではなく `file-list`、`toc` ではなく `table-of-contents`）。
- 列挙する定数（セレクターなど）は配列で定義し、使う側で `join` する。

### 2.2 ESLint と型チェック

| 設定 | 目的 |
|---|---|
| `eslint:recommended` と `typescript-eslint` の推奨設定 | `no-redeclare`（関数の再定義の禁止）と `no-func-assign`（関数への再代入の禁止）を含む |
| `func-style: ["error", "declaration"]` | `const` に代入する形の関数を禁止し、`function` 宣言にそろえる。関数全体に型を付けたい場面があれば、使う版の ESLint に `allowTypeAnnotation` があるか確かめる |
| `@typescript-eslint/no-use-before-define` を `{ functions: false }` | 「概要 → 詳細」の順（下で定義した関数を上から呼ぶ）を許可する |
| `tsc --noEmit` | 型チェック。関数の再定義（TS2393）と再代入（TS2630）もここで検出される |

`docker_run.sh` に、ESLint と `tsc --noEmit` を実行するコマンド（例：`lint`）を用意する。

## 3. スコープ

### 3.1 入れるもの

| # | 項目 | 使う予定のもの | 合格の基準 |
|---|---|---|---|
| 1 | 入力と前処理 | — | §4.1 |
| 2 | サイドバー | `vitepress-sidebar` | §4.2 |
| 3 | Mermaid | `vitepress-plugin-mermaid` | §4.3 |
| 4 | D2 | `@terrastruct/d2`（D2.js）を包む自作の Vue コンポーネント | §4.4 |
| 5 | 日本語の全文検索 | 標準のローカル検索（MiniSearch）と `Intl.Segmenter` | §4.5 |
| 6 | Vue テンプレートの対策 | markdown-it のプラグイン（自作） | §4.6 |
| 7 | md と画像を出力に含める | — | §4.7 |
| 8 | ローカルでの確認 | Docker | §4.8 |
| 9 | ビルドの時間 | — | §4.9 |
| 10 | S3 へのアップロードと CloudFront での表示 | `@aws-sdk/client-s3`、`@aws-sdk/client-cloudfront` | §4.10 |
| 11 | ヘッダーのナビゲーション（1 階層目をヘッダーに、サイドバーには 1 階層目ごとの中身を出す） | VitePress の `themeConfig.nav` と複数のサイドバー | §4.11 |

VitePress の標準で付いてくる次の機能は、作業はせず、動くことだけ確かめる。

- ページの右側の目次（見出しの一覧）
- 前と次のページへのリンク
- ダークモード
- 相対パスの `.md` へのリンクの変換
- リンク切れの検出（既定ではビルドが失敗する）

### 3.2 入れないもの

| 項目 | 扱い |
|---|---|
| コメント（レビューのメモ） | PoC のあとの最初の段階で入れる（§6） |
| スライド表示 | 当面は入れない |
| Bitbucket Pipelines、PR（Pull Request）ごとのプレビュー、OIDC（OpenID Connect）のロールでの公開 | PoC のあと。公開の仕組みは §4.10 で確かめれば十分（→ 既存の AWS の環境を使えるので、§4.10 と一緒に作り、Pipelines の最初の実行を §4.10 の確認にすることにした） |
| ソースコードへのリンク、ブランチとコミットの表示 | PoC のあと |
| シンボリックリンク | PoC のあと。前処理のコピーで対応できる見込み（→ README を文書に載せるために、前処理のコピーで対応した） |
| OpenAPI | PoC のあと。`vitepress-openapi` などを検討する |

## 4. 検証項目と合格の基準

確認用の md は、確認用の導入先のリポジトリの `documents/project_documents` を使う。足りない書き方（§4.6 の壊れやすい書き方など）は、docs-press の中にサンプルの md を用意する。

### 4.1 入力と前処理

- options の JSON を標準入力から受け取り、`documents_directory`（カレントディレクトリ、つまり導入先のリポジトリのルートからの相対パス）の中身を、docs-press の中の作業フォルダにコピーしてからビルドする。
  - 作業フォルダにコピーする理由：Vite は既定で、プロジェクトの外のファイルの配信や、そこからの依存パッケージの解決を制限するため（`srcDir` で外を直接指す方式は採らない）。
- 名前が `_` または `.` で始まるファイルとフォルダ（例：`_draft.md`、`_wip/`）はコピーしない。
- options の形は次のとおり。公開先の設定は `web_publisher.<type>` に書く。

  ```json
  {
    "documents_directory": "documents/project_documents",
    "web_publisher": {
      "type": "local",
      "local": { "output_directory": "_publish_docs_press" }
    }
  }
  ```

- options の形が誤っている場合は、どの項目が誤っているかを出して終了する。秘密の値（認証情報）はエラーの出力に含めない。

### 4.2 サイドバー

front matter の `title` と `order` で、次の規則のとおりに並ぶこと。

| 項目 | 決め方 | 指定がない場合 |
|---|---|---|
| ページのタイトル | front matter の `title` | ファイル名（拡張子 `.md` を除く） |
| ページの並び順 | front matter の `order`（数値の小さい順） | ファイル名の昇順 |
| セクション名 | フォルダ内の `index.md` の `title` | フォルダ名 |
| セクションの並び順 | フォルダ内の `index.md` の `order` | フォルダ名の昇順 |
| サイトのタイトル | 公開するフォルダの直下の `index.md` の `title` | `Documents` |

- `order` を指定したものが先に並び、指定のないものはその後にファイル名順で並ぶ。ページとセクションは同じルールで混ぜて並べる。
- 見出し（H1）はタイトルに使わない。
- `index.md` はセクションのトップページになり（セクション名をクリックすると開く）、ページの一覧には含めない。
- front matter が YAML として壊れている場合は、警告を出して front matter なしとして扱う（ビルドを止めない）。
- `vitepress-sidebar` のオプションで足りない部分は、自作の設定で補う。どこまでプラグインで済んだかを結果に書く。

### 4.3 Mermaid

- `` ```mermaid `` のコードブロックが、ブラウザで図として描画されること。
- 構文エラーのある図は、その位置にエラーが表示されること（ページ全体が壊れないこと）。
- ダークモードでも読めること。

### 4.4 D2

- `` ```d2 `` のコードブロックが、ブラウザで図として描画されること。
- D2.js（約 8MB）は、D2 の図を含むページを開いたときだけ読み込むこと。
- レイアウトエンジンに ELK（Eclipse Layout Kernel）を指定できること（`vars: { d2-config: { layout-engine: elk } }`）。
- 構文エラーのある図は、その位置にエラーが表示されること。

### 4.5 日本語の全文検索

- 「在庫引当」で「在庫引当処理」が見つかるなど、日本語が部分一致で見つかること。
- 空白で区切った語で AND 検索になること。
- 標準のローカル検索で足りない場合は、Pagefind への切り替えを検討し、その判断を結果に書く。

### 4.6 Vue テンプレートの対策

markdown-it のプラグインで、次のものを **ただの文字として表示する** ようにする（書き手が `v-pre` などを意識しなくてよいようにする）。

- 地の文の `{{ }}`
- 地の文の、タグに見える文字列（例：`<OrderId>`、`<order>`）

確認用のサンプルの md に、次のものを含める。

| 書き方 | 期待する表示 |
|---|---|
| 地の文の `{{ orderId }}`、`{{ 1 + 1 }}` | 書いたとおりの文字 |
| 地の文の `<OrderId>`（閉じていない）、`<order>` | 書いたとおりの文字。ビルドが失敗しない |
| インラインコードの `` `{{ orderId }}` `` | 書いたとおりの文字 |
| コードブロックの中の `{{ }}` | 書いたとおりの文字（VitePress が既定で `v-pre` を付ける） |
| `<details>` や `<br>` などの HTML のタグ | HTML として表示される |

- 対策の前に、対策なしでそれぞれの書き方がどうなるか（ビルドが失敗する／黙って表示が変わる）を記録する。
- md の中で Vue のコンポーネントを使う機能は使えなくなってよい。

### 4.7 md と画像を出力に含める

- 公開するフォルダの中身（md と画像。§4.1 の除外を適用したもの）を、そのままビルドの出力先にもコピーする。AI（人工知能）やほかのツールが md を直接読めるようにするため。
- `order.html` と `order.md` が同じ場所に並ぶこと。元の md の中の画像への相対パス（`img/system.svg` など）が、コピーした md から見ても正しいこと。
- `vitepress-plugin-llms` のように、md のコピーと AI 向けの目次（`llms.txt`）を作るプラグインがあれば、使えるか確かめる。

### 4.8 ローカルでの確認

導入先のリポジトリのルートで、次のように実行できること。

```bash
./docs-press/docker_run.sh build < docs_press_options.local.json   # 出力先に出力する
./docs-press/docker_run.sh preview                                  # 出力したものを配信する
./docs-press/docker_run.sh dev < docs_press_options.local.json     # md の編集がすぐ反映される
./docs-press/docker_run.sh lint                                     # ESLint と型チェック
```

- `node_modules` は Docker のイメージに入れる（導入先で `npm install` しない）。
- コンテナは手元のユーザー ID で動かし、出力したファイルの持ち主を手元のユーザーにする。
- `dev` で、md の本文の編集、md の追加・削除、`title`・`order` の変更が反映されるか確かめる。反映されないものは結果に書く。

### 4.9 ビルドの時間

- ダミーの md を 100 ファイル用意して、`build` の時間を測る。md には Mermaid と D2 の図、コードブロック、表を含める。
- 目安は 10〜30 秒程度（実測ではない見積もり）。大きく超える場合は、どの処理に時間がかかっているかを調べる。
- ダミーの md は、作るスクリプトを用意して、生成したものは git 管理しない。

### 4.10 S3 へのアップロードと CloudFront での表示

#### アップロード先

- 既存のバケットと CloudFront のディストリビューションを使う。
- prefix は `docs/press/main`、プレビューは `docs/press/preview/pr-<番号>` にする。同じバケットのほかの公開先の prefix の下には置かない。
- VitePress の `base` を prefix に合わせる（例：`/docs/press/main/`）。

#### options

```json
{
  "documents_directory": "documents/project_documents",
  "web_publisher": {
    "type": "s3",
    "s3": {
      "bucket": "<bucket>",
      "prefix": "docs/press/main",
      "region": "ap-northeast-1",
      "cloudfront_distribution_id": "<distribution-id>",
      "base_url": "https://<domain>",
      "credentials": {
        "access_key_id": "...",
        "secret_access_key": "...",
        "session_token": "..."
      }
    }
  }
}
```

- `session_token`、`cloudfront_distribution_id`、`base_url` は任意。
- 認証情報は AWS（Amazon Web Services）の SDK（Software Development Kit）に明示的に渡す。環境変数や `~/.aws/` の設定は読まない。
- options を書いたファイル（`docs_press_options.local.json` など）は、導入先の `.gitignore` に追加する。

#### アップロードの処理

- Content-Type は拡張子で決める。少なくとも次のものは固定する：`.md` は `text/markdown; charset=utf-8`、`.html` は `text/html; charset=utf-8`、`.js` は `text/javascript; charset=utf-8`、`.css` は `text/css; charset=utf-8`、`.json` は `application/json; charset=utf-8`、`.svg` は `image/svg+xml`。
- Cache-Control は、ファイル名にハッシュが付く `assets/` の下を `max-age=31536000, immutable`、それ以外（HTML、md、画像など）を `no-cache` にする。
- 今回の出力に含まれないファイルは、prefix の下から削除する。一覧は prefix の末尾に `/` を付けて取得し、prefix の外は絶対に削除しない（`docs/press/main` のときに `docs/press/main-old/` を消さないため）。
- 同時に複数のファイルをアップロードする。
- `cloudfront_distribution_id` があれば、prefix の下のキャッシュを無効化（invalidation）する。完了は待たない。
- 最後に、公開した URL（`<base_url>/<prefix>/index.html`）を出力する。

#### CloudFront 側の設定（手順を用意し、設定は利用者が行う）

- **CloudFront Functions**：フォルダの URL（末尾が `/`）に `index.html` を付け足す。`cleanUrls` を有効にする場合は、拡張子のない URL に `.html` を付け足す処理も入れる。関数のコードは docs-press に置く。
- **関数は、`docs/press/*` のパスにだけ効くキャッシュビヘイビアを新しく作って、そこに付ける。** 既定のビヘイビアに付けると、同じディストリビューションで配信しているほかのサイトの URL も書き換わるため。
- **404 ページ**：OAC（Origin Access Control）を使うと、存在しないファイルへのアクセスは 403 になる。カスタムエラーレスポンスで 403 を `404.html` に向ける設定はディストリビューション全体に効くため、PoC では設定しない。手順の中で影響を説明するだけにする。
- 権限のポリシーは、prefix の下のオブジェクトの作成と削除、バケットの一覧、invalidation の作成だけを許可する。

#### 合格の基準

- CloudFront の URL で、トップページ、フォルダのトップ（`/api/` など）、各ページ、検索、図が表示されること。
- 元の md（`.../api/order/create.md`）を直接開いて、日本語が文字化けせずに表示されること。
- 2 回目の公開で、削除した md のページが S3 から消えていること。

### 4.11 ヘッダーのナビゲーション

サイドバーの 1 階層目をヘッダーに移し、サイドバーには開いているページが属する 1 階層目の中だけを、リンクではない見出しの下に出す（[Vite のドキュメント](https://ja.vite.dev/config/) と同じ形）。サイドバーの並び（§4.2）とは別の動きなので、別の項目にする。決めたこと、実装の方針、合格の基準は [ヘッダーのナビゲーションの計画](header-navigation-plan.md) に書く。

## 5. 進め方

新しいチャットで、次の順に進める。段階ごとにチャットを分けてもよい。

1. VitePress のプロジェクトの土台、Docker、`docker_run.sh`、ESLint と型チェック（§2、§4.8 の `lint`）
2. 入力と前処理、サイドバー（§4.1、§4.2）
3. Mermaid、D2、検索（§4.3〜§4.5）
4. Vue テンプレートの対策、md と画像のコピー（§4.6、§4.7）
5. ビルドの時間の計測（§4.9）
6. S3 へのアップロードと CloudFront の手順（§4.10）。実際の公開は利用者が行う
7. ヘッダーのナビゲーション（§4.11）。2 のあとなら、ほかの段階と並べて進めてよい

ライブラリの版は、着手する時点で最新の安定版を使い、版を固定する（`package-lock.json` を git 管理する）。プラグインの機能や設定の名前は、この計画を書いた時点の知識によるので、着手時に公式のドキュメントで確かめる。

git の commit・push・ブランチの操作は利用者が行う。

## 6. 結果のまとめ方と次の段階

- 検証項目ごとに、合格したか、プラグインで済んだか自作が要ったか、気になった点を `documents/design/poc-result.md` に書く。
- 結果をもとに、docs-press を本格的に作るかを判断する。
- 作る場合、次の段階で入れるもの：
  1. コメント（レビューのメモ）。Vue のコンポーネントとして作る
  2. Bitbucket Pipelines（OIDC のロール、PR ごとのプレビューを含む）
  3. ソースコードへのリンク、ブランチとコミットの表示
  4. OpenAPI
