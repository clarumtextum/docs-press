# docs-press

Markdown を VitePress で表示して公開するツール。

## 目次

- [始める](#始める)
  - [事前準備](#事前準備)
  - [ローカルで試す](#ローカルで試す)
    - [options](#options)
  - [S3 + CloudFront への公開](#s3--cloudfront-への公開)
    - [権限のポリシーを作る（ロール、ユーザーで共通）](#権限のポリシーを作るロールユーザーで共通)
    - [IAM ロールを用意する（推奨）](#iam-ロールを用意する推奨)
    - [IAM ユーザーを用意する](#iam-ユーザーを用意する)
    - [CloudFront の設定](#cloudfront-の設定)
    - [Bitbucket Pipelines で公開する](#bitbucket-pipelines-で公開する)
    - [GitHub Actions で公開する](#github-actions-で公開する)
    - [手元から公開する](#手元から公開する)
- [カスタマイズ](#カスタマイズ)
  - [front matter](#front-matter)
  - [サイトの設定](#サイトの設定)
    - [navigation（ヘッダーの項目）](#navigationヘッダーの項目)
    - [outline（ページの右の目次）](#outlineページの右の目次)
- [Markdown の解釈](#markdown-の解釈)
- [コメント](#コメント)
- [開発](#開発)
  - [仕組み](#仕組み)
  - [テスト](#テスト)
  - [依存パッケージの検査](#依存パッケージの検査)
  - [依存パッケージを変える](#依存パッケージを変える)

## 始める

### 事前準備

- 本リポジトリを、導入先のリポジトリに submodule として追加する。以降のコマンドは、導入先のリポジトリのルートで実行する。

  ```bash
  git submodule add git@{本リポジトリのパス} docs-press
  ```

- 公開するドキュメントを置くフォルダを決める。
  - 例：`documents`
    - `{リポジトリのルート}/documents/` の下を公開する場合の例。以降の例は、このフォルダを前提にしている。

### ローカルで試す

手元で Docker を使えるようにしておく（ビルドなどはコンテナの中で動かす）。

1. options の JSON をリポジトリのルートに用意する。`documents_directory` には、事前準備で決めたフォルダを書く（`documents` なら、例のままでよい）。

   ```bash
   cp docs-press/options.local.example.json docs_press_options.local.json
   ```

2. 出力先と options のファイルを、リポジトリの `.gitignore` に追加する。
3. 次のコマンドで実行する。

```bash
./docs-press/docker_run.sh build [--publish_base_path path] < docs_press_options.local.json
                                                                    # ビルドして、出力先に出力する
./docs-press/docker_run.sh preview [dir] [port] [--publish_base_path path]
                                                                    # 出力したもの（既定 documents/_publish_docs_press）を http://localhost:28090/ で配信する
./docs-press/docker_run.sh dev [port] < docs_press_options.local.json
                                                                    # 開発サーバーを http://localhost:28091/ で起動する（md の編集がすぐ反映される）
```

- ポートは、引数 > リポジトリのルートの `.env`（雛形は `docs-press/.env.example`）の `DOCS_PRESS_PREVIEW_PORT`・`DOCS_PRESS_DEV_PORT` > 既定の順に決まる。
- 出力先の中身は、build のたびに消してから出力し直す。カレントディレクトリ、docs-press、公開するフォルダと重なる場所は、出力先に指定できない。ただし、公開するフォルダの中でも、名前が `_` で始まるフォルダ（例：`documents/_publish_docs_press`）は公開しないので、出力先にできる（docs-press 自身のリポジトリで `documents` を公開するときも同じ）。
- 出力したものを、手で `https://xxx.cloudfront.net/bucket/aaa/index.html` のような場所に置くなら、`build` の `--publish_base_path` に URL のパス（`/bucket/aaa/`）を指定する。JS や CSS、ページへのリンクは `base` からの絶対パスで出力されるので、配信する URL とそろえないと表示が壊れる。指定しなければルート（`/`）。`./` のような相対パスは指定できない。`--publish_base_path` は `local` の公開先でだけ指定できる（`s3` の `base` は prefix で決まる）。
- `--publish_base_path` を付けて build した出力は、`preview` にも同じ `--publish_base_path` を指定して確かめる（`http://localhost:28090/bucket/aaa/` で配信する）。

#### options

```json
{
  "documents_directory": "documents",
  "web_publisher": {
    "type": "local",
    "local": { "output_directory": "documents/_publish_docs_press" }
  }
}
```

| 項目 | 内容 |
|---|---|
| `documents_directory` | 公開するフォルダ。リポジトリのルートからの相対パス。この中にあっても、名前が `_` または `.` で始まるファイルとフォルダは公開しない |
| `web_publisher.type` | 公開先。`local`（手元のフォルダ）か `s3`（後述の「S3 + CloudFront への公開」） |
| `web_publisher.local.output_directory` | 出力先。リポジトリのルートからの相対パス |
| `git_service` | 任意。ドキュメントを管理している Git のサービス（`type` は `bitbucket` か `github`）と、`repository`（`ワークスペース/リポジトリ`、`オーナー/リポジトリ`）、`commit`（ビルドするコミット）。公開するフォルダの外のファイルへのリンクを、そのファイルを表示する URL にするのに使う。`access_token` もあれば、公開したページの URL をコミットのステータスに書き込む。CI（Continuous Integration）では `bitbucket-pipelines-options.ts`・`github-actions-options.ts` が必ず入れるので、手で書くことはふつうない |

### S3 + CloudFront への公開

導入先のリポジトリの CI（Continuous Integration）で公開するフォルダをビルドして S3 にアップロードし、CloudFront 経由で閲覧する。AWS 側のリソースを用意してから、使う CI の節の手順で公開の仕組みを置く。

docs-press は AWS（Amazon Web Services）のリソースを作らない。次のものを用意する。

| 項目 | 内容 |
|---|---|
| S3 バケット | 非公開にする。静的ウェブサイトホスティングは使わない |
| CloudFront のディストリビューション | オリジンは S3 の REST エンドポイント＋OAC（Origin Access Control）。docs-press の prefix に、CloudFront Functions を付けたキャッシュビヘイビアを足す（後述の「CloudFront の設定」） |
| IAM（Identity and Access Management）ロール、または IAM ユーザー | 公開に使う権限を持たせる。IAM ロール（推奨）は「IAM ロールを用意する」、IAM ユーザーは「IAM ユーザーを用意する」の手順で作る。どちらも、先に「権限のポリシーを作る」でポリシーを作っておく |

接続元の IP アドレスなどで閲覧を制限する場合は、CloudFront に WAF（Web Application Firewall）を付ける。

#### 権限のポリシーを作る（ロール、ユーザーで共通）

`<bucket>`、`<prefix>`、`<account-id>`、`<distribution-id>` を置き換える。`<prefix>` は、master とプレビューの配置先に共通する部分（例：`docs/press/main` と `docs/press/preview/pr-123` なら `docs/press`）。prefix を使わない場合は `<prefix>/` を除く。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::<bucket>" },
    { "Effect": "Allow", "Action": ["s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::<bucket>/<prefix>/*" },
    { "Effect": "Allow", "Action": "cloudfront:CreateInvalidation", "Resource": "arn:aws:cloudfront::<account-id>:distribution/<distribution-id>" }
  ]
}
```

- `cloudfront:CreateInvalidation` は、`DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID` を設定する場合だけ必要。
- IAM のコンソールで「ポリシー」→「ポリシーの作成」を開き、「JSON」に上の JSON を貼り付けて、名前（例：`docs-press-publish`）を付けて作る。

#### IAM ロールを用意する（推奨）

長期間有効なアクセスキーを CI に保存せずに済む。CI のジョブが発行する OIDC（OpenID Connect）のトークンで、ロールを一時的に引き受ける。ID プロバイダの URL、Audience、信頼ポリシーの `sub` の条件は CI ごとに違うので、使う CI の節で確かめる（Bitbucket Pipelines は「IAM ロールに使う値」、GitHub Actions は「IAM ロールに使う値（GitHub Actions）」）。

1. **ID プロバイダを登録する：** IAM のコンソールで「ID プロバイダ」→「プロバイダを追加」を開き、タイプに「OpenID Connect」、URL に CI の ID プロバイダの URL（末尾に `/` を付けない）、対象者に Audience を入れて追加する。ロールと同じ AWS アカウントに登録する。同じプロバイダを登録済みなら、この手順は要らない
2. **ロールを作る：** IAM のコンソールで「ロール」→「ロールを作成」を開き、「カスタム信頼ポリシー」に次の信頼ポリシーを貼り付ける。「許可を追加」で「権限のポリシーを作る」のポリシーを付け、名前（例：`docs-press-ci`）を付けて作る
3. **ARN を控える：** 作ったロールの ARN（Amazon Resource Name）を、使う CI の節の手順で CI に設定する

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Federated": "arn:aws:iam::<account-id>:oidc-provider/<provider>" },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": { "<provider>:aud": "<audience>" },
        "StringLike": { "<provider>:sub": "<sub>" }
      }
    }
  ]
}
```

- `<provider>` は ID プロバイダの URL から `https://` を除いたもの。`Federated` の値は、1. の ID プロバイダの詳細画面の ARN と同じ。
- `<sub>` は、ロールを引き受けられるリポジトリを限定するための条件。ほかのリポジトリから使われないよう、必ず付ける。値は使う CI の節で確かめる。複数のリポジトリから使う場合は、`StringLike` の値を配列にする。

ロールの引き受けに失敗したときは、エラーで原因を絞り込める。

| エラー | 主な原因 |
|---|---|
| `InvalidIdentityToken` | ID プロバイダを登録していない。または、登録したプロバイダの URL・Audience がトークンと合っていない |
| `AccessDenied`（`Not authorized to perform sts:AssumeRoleWithWebIdentity`） | 信頼ポリシーの `aud` か `sub` の条件、または `Federated` の値が合っていない |

#### IAM ユーザーを用意する

OIDC を使えない場合の方法。期限のないアクセスキーを CI に保存するので、漏れたときの影響が IAM ロールより大きい。

1. IAM のコンソールで「ユーザー」→「ユーザーの作成」を開き、コンソールへのアクセスなしでユーザー（例：`docs-press-ci`）を作り、「権限のポリシーを作る」のポリシーを直接付ける
2. 作ったユーザーの「セキュリティ認証情報」タブで、ユースケース「AWS の外部で実行されるアプリケーション」のアクセスキーを作る
3. 「アクセスキー」と「シークレットアクセスキー」を、使う CI の節の手順で CI に設定する（秘密の値として保存する）

- シークレットアクセスキーは、作成した画面でしか表示されない。
- キーを入れ替えるときは、新しいキーを作る → CI の変数を書き換える → 公開が成功するのを確かめる → 古いキーを無効化して削除する、の順にすると、公開を止めずに済む。

#### CloudFront の設定

VitePress は `/api/` のようなフォルダの URL でリンクするが、S3 には `api/index.html` のキーしかない。OAC で S3 を読む場合、S3 は `index.html` を補わないので、CloudFront Functions で補う。

1. **関数を作る：** CloudFront のコンソールで「関数」→「関数を作成」を開き、ランタイムに `cloudfront-js-2.0` を選んで作る。コードに `cloudfront/append-index-html.js` の中身を貼り付けて保存し、「発行」タブで発行する
2. **キャッシュビヘイビアを足す：** ディストリビューションの「ビヘイビア」→「ビヘイビアを作成」を開き、次のように入れる
   - パスパターン：docs-press の prefix に共通する部分（例：`docs/press/*`）
   - オリジン：S3 のオリジン
   - 関数の関連付け：「ビューワーリクエスト」に「CloudFront Functions」で 1. の関数
3. 既定のビヘイビアより優先されるよう、ビヘイビアの順番で上に置く

- 同じディストリビューションでほかのサイトも配信している場合は、関数を docs-press の prefix だけに効くビヘイビアに付ける。既定のビヘイビアに付けると、ほかのサイトの URL も書き換わる。
- **404 ページは出ない。** OAC では、存在しないファイルへのアクセスは 403 になる。カスタムエラーレスポンスで 403 を `404.html` に向ける設定はディストリビューション全体に効くので、docs-press では設定していない。

#### Bitbucket Pipelines で公開する

master ブランチに push すると、Bitbucket Pipelines が公開するフォルダをビルドして S3 にアップロードする。PR（Pull Request）を作ると、PR ごとのプレビューも別の場所に公開する。

##### IAM ロールに使う値

「IAM ロールを用意する」で使う値は、導入先のリポジトリの「Repository settings」→「Pipelines」→「OpenID Connect」で確かめる。

| 値 | 確かめる場所 |
|---|---|
| ID プロバイダの URL | 「Identity provider URL」 |
| Audience | 「Audience」 |
| `<sub>` | 「Repository UUID」（UUID（Universally Unique Identifier）。`{}` を含む）の直後に `*` を付けたもの |

- ID プロバイダはワークスペースごとに 1 つ。同じワークスペースのリポジトリで登録済みなら、登録し直さなくてよい。
- `<sub>` は、UUID の直後に `*` を付ける（`:*` ではなく）。step に `deployment:` を付けると、UUID の後ろが `:` 以外で続くことがあるため。
- `<sub>` の条件がないと、同じワークスペースのほかのリポジトリからもロールを引き受けられる。
- step に `oidc: true` が必要（後述の「bitbucket-pipelines.yml を置く」）。
- 作ったロールの ARN は、Repository variables の `DOCS_PRESS_AWS_ROLE_ARN` に設定する。

##### Repository variables を設定する

リポジトリの「Repository settings」→「Repository variables」で、公開先の環境と認証情報を設定する。公開するフォルダと配置先は、ここではなく step の引数で指定する。

| 変数 | 必須 | Secured | 内容 |
|---|---|---|---|
| `DOCS_PRESS_S3_BUCKET` | 必須 | | バケット名 |
| `DOCS_PRESS_AWS_REGION` | 必須 | | バケットのリージョン（例：`ap-northeast-1`） |
| `DOCS_PRESS_AWS_ROLE_ARN` | | | IAM ロールの ARN。設定すると IAM ロールで認証し、アクセスキーの変数は使わない |
| `DOCS_PRESS_AWS_ACCESS_KEY_ID` | ロールなしなら必須 | ✅ | IAM ユーザーのアクセスキー ID |
| `DOCS_PRESS_AWS_SECRET_ACCESS_KEY` | ロールなしなら必須 | ✅ | IAM ユーザーのシークレットアクセスキー |
| `DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID` | | | 設定すると、公開の後に prefix の下の CloudFront のキャッシュを無効化（invalidation）する |
| `DOCS_PRESS_BASE_URL` | | | バケットのルートを閲覧するときの URL（例：`https://d111111abcdef8.cloudfront.net`）。設定すると、公開したページの URL をログに出す。スキームを省くと `https://` を付ける |
| `DOCS_PRESS_BITBUCKET_ACCESS_TOKEN` | | ✅ | Bitbucket の Repository Access Token（スコープは **Repositories: Read**。作り方は表の下の「`DOCS_PRESS_BITBUCKET_ACCESS_TOKEN` の作り方」）。`DOCS_PRESS_BASE_URL` と一緒に設定すると、公開したページの URL をコミットのビルドステータスに書き込み、PR の画面から 1 クリックで開けるようにする |

- `DOCS_PRESS_AWS_ROLE_ARN` があれば IAM ロールを使い、なければアクセスキーを使う。どちらで認証したかは、ログの `認証:` の行で分かる。
- 必須の変数が足りない場合と、IAM ロールを使うのに step に `oidc: true` がない場合は、そのことを表示して止まる（値は表示しない）。
- **`DOCS_PRESS_BITBUCKET_ACCESS_TOKEN` の作り方：** 「Repository settings」→「Access tokens」で、スコープを **Repositories: Read** にして作る。新しいビルドステータスの作成は Read で足りる（[Atlassian の告知](https://developer.atlassian.com/cloud/bitbucket/bitbucket-api-changes-commit-status)）。トークンは step の中のすべてのプロセス（依存パッケージを含む）から環境変数として読めるので、漏れたときの影響を抑えるために Write や Pull requests の権限は付けない。ビルドステータスは、PR の画面のビルドの一覧に「ドキュメント（`<prefix>`）」として出て、クリックすると公開したページが開く。書き込みに失敗しても、警告（`警告: ビルドステータスを書き込めませんでした:`）を出すだけで、公開は失敗にしない。

##### Pipelines から docs-press を取得できるようにする

Bitbucket Pipelines は submodule を自動で取得しないので、step の中で `git submodule update --init` を実行する。そのために、導入先のリポジトリの Pipelines の SSH（Secure Shell）鍵で docs-press を読めるようにする。

1. 導入先のリポジトリの「Repository settings」→「Pipelines」→「SSH keys」で鍵を作り、公開鍵をコピーする
2. docs-press のリポジトリの「Repository settings」→「Access keys」に、その公開鍵を登録する（読み取り専用）

##### bitbucket-pipelines.yml を置く

導入先のリポジトリのルートに、次の内容の `bitbucket-pipelines.yml` を置く。`--documents-directory`、`--s3-prefix`、`includePaths` の値はプロジェクトごとに決める。docs-press 自身の `bitbucket-pipelines.yml` も同じ step で、導入先と同じ `./docs-press/...` のパスで実行できるよう、`docs-press/` にシンボリックリンクを置いている。

```yaml
definitions:
  caches:
    # npm ci は node_modules を毎回作り直すので、ダウンロードしたパッケージ（~/.npm）をキャッシュする
    npm: ~/.npm
  steps:
    - step: &docs-press-publish-step-common
        name: Publish documents
        # Node（Node.js）の LTS（Long Term Support）版。submodule の取得に git を使うので slim ではないもの
        image: node:24
        caches:
          - npm
        # IAM ロールで認証する場合に、OIDC のトークンを発行する
        oidc: true
        # 公開するフォルダか docs-press の版が変わったときだけ実行する
        condition:
          changesets:
            includePaths:
              - "documents/**"
              - "docs-press"

pipelines:
  branches:
    master:
      - step:
          <<: *docs-press-publish-step-common
          script:
            - git submodule update --init
            - |
              ./docs-press/bitbucket-pipelines-options.ts \
                --documents-directory 'documents' \
                --s3-prefix 'docs/press/main' \
                | ./docs-press/publish.sh
  pull-requests:
    '**':
      - step:
          <<: *docs-press-publish-step-common
          name: Publish preview documents
          script:
            - git submodule update --init
            - |
              ./docs-press/bitbucket-pipelines-options.ts \
                --documents-directory 'documents' \
                --s3-prefix "docs/press/preview/pr-${BITBUCKET_PR_ID:?}" \
                | ./docs-press/publish.sh
```

| 引数 | 内容 |
|---|---|
| `--documents-directory` | 公開するフォルダ。リポジトリのルートからの相対パス |
| `--s3-prefix` | バケットの中の配置先のフォルダ。前後の `/` は無視する。空文字列（`''`）ならバケットのルート |

- `bitbucket-pipelines-options.ts` が引数と変数から options の JSON を作り、`publish.sh` が依存パッケージを `npm ci` で入れてからビルドして公開する。`DOCS_PRESS_BITBUCKET_ACCESS_TOKEN` があれば、公開したページの URL をビルドステータスに書き込む。
- options の `git_service` には、Pipelines が設定する `BITBUCKET_REPO_FULL_NAME` と `BITBUCKET_COMMIT` を常に入れる（トークンがなくても）。公開するフォルダの外のファイルへのリンクを、Bitbucket でそのファイルを表示する URL にするため（「Markdown の解釈」）。
- 配置先は VitePress の `base`（`/<prefix>/`）にもなる。JS や CSS、ページへのリンクは `/<prefix>/...` の絶対パスで出力されるので、公開したものを別の場所に移すと表示が壊れる。
- 公開のたびに、prefix の下にあって今回の公開に含まれないファイルを削除する。prefix の外は削除しない。**そのため、ほかの公開先を自分の prefix の下に置かない**（master とプレビューは、`docs/press/main` と `docs/press/preview/...` のように兄弟の位置に置く）。
- 公開した後、`https://<ドメイン>/<prefix>/index.html` を開いて確かめる。

##### PR ごとのプレビュー

`pull-requests` のパイプラインは、PR を作ったときと、PR のブランチに push したときに実行され、`docs/press/preview/pr-<PR 番号>/` に公開する。下書き（draft）の PR でも実行されるので、レビューを依頼する前のセルフチェックにも使える。

- PR のパイプラインは、マージ先のブランチを取り込んだ状態でビルドされる。プレビューは「マージしたらこうなる」という表示になる。
- `${BITBUCKET_PR_ID:?}` は、PR 以外のパイプラインで使われて値が空のときに止めるための書き方。
- PR を閉じてもプレビューは自動では消えない。S3 のライフサイクルルールで、`docs/press/preview/` の下のオブジェクトを一定の日数（例：30 日）の後に削除する（フィルタのプレフィックスに `docs/press/main/` を含めない）。

#### GitHub Actions で公開する

master ブランチに push すると、GitHub Actions が公開するフォルダをビルドして S3 にアップロードする。PR を作ると、PR ごとのプレビューも別の場所に公開する。`DOCS_PRESS_BASE_URL` を設定すると、公開したページの URL をコミットのステータスに書き込み、PR の画面のチェックの一覧から 1 クリックで開けるようにする（後述の「ワークフローを置く」）。

##### IAM ロールに使う値（GitHub Actions）

「IAM ロールを用意する」で使う値は、次のとおり。GitHub Actions では、どのリポジトリでも同じ。

| 値 | 内容 |
|---|---|
| ID プロバイダの URL | `https://token.actions.githubusercontent.com` |
| Audience | `sts.amazonaws.com`（`github-actions-options.ts` がこの値でトークンを発行する） |
| `<sub>` | `repo:<owner>@<owner の ID>/<repository>@<repository の ID>:*`（例：`repo:my-org@123/my-project@456:*`）か、`repo:<owner>/<repository>:*`（例：`repo:my-org/my-project:*`）。どちらになるかは下の注意を参照 |

- ID プロバイダは AWS アカウントごとに 1 つ。ほかのリポジトリのために登録済みなら、登録し直さなくてよい。
- `<sub>` の形は、リポジトリによって違う。2026-07-15 より後に作った（名前を変えた、移管した）リポジトリは、名前が変わっても別のリポジトリと取り違えないよう、owner とリポジトリの ID を含む形になる。それより前のリポジトリは、ID のない形のまま。確実なのは、公開の job のログに出る `sub:` の行（`github-actions-options.ts` が、OIDC のトークンの `iss`、`aud`、`sub` だけを出す）を見て合わせること。値が合わないと、`AccessDenied: Not authorized to perform sts:AssumeRoleWithWebIdentity` で失敗する。
- `<sub>` の `:*` は、master の push（`ref:refs/heads/master`）と PR（`pull_request`）の両方を許すため。`<sub>` の条件がないと、GitHub のどのリポジトリからでもロールを引き受けられるので、必ず付ける。
- job に `permissions: id-token: write` が必要（後述の「ワークフローを置く」）。
- 作ったロールの ARN は、Variables の `DOCS_PRESS_AWS_ROLE_ARN` に設定する。

##### Variables と Secrets を設定する

リポジトリの「Settings」→「Secrets and variables」→「Actions」で、公開先の環境と認証情報を設定する。変数の名前と意味は「Repository variables を設定する」と同じ（`DOCS_PRESS_BITBUCKET_ACCESS_TOKEN` は使わない）。秘密の値は「Secrets」に、それ以外は「Variables」に置く。

| 変数 | 置く場所 |
|---|---|
| `DOCS_PRESS_S3_BUCKET`、`DOCS_PRESS_AWS_REGION`、`DOCS_PRESS_AWS_ROLE_ARN`、`DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID`、`DOCS_PRESS_BASE_URL` | Variables |
| `DOCS_PRESS_AWS_ACCESS_KEY_ID`、`DOCS_PRESS_AWS_SECRET_ACCESS_KEY`、`DOCS_PRESS_SSH_KEY`（次の節） | Secrets |
| `DOCS_PRESS_GITHUB_TOKEN` | 設定しない（ワークフローで `secrets.GITHUB_TOKEN` から渡す） |

- GitHub Actions は Variables と Secrets を環境変数にしないので、ワークフローの step の `env` で `vars.*` と `secrets.*` から渡す（後述の「ワークフローを置く」）。設定していない変数は空文字列になり、未設定と同じに扱う。
- 必須の変数が足りない場合と、IAM ロールを使うのに job に `permissions: id-token: write` がない場合は、そのことを表示して止まる（値は表示しない）。

##### GitHub Actions から docs-press を取得できるようにする

ワークフローの step の中で `git submodule update --init` を実行する（Bitbucket Pipelines と同じ）。取得先は `.gitmodules` の URL なので、docs-press を置いたホストの URL にしておく。docs-press が公開リポジトリで URL が HTTPS なら、この節の手順は要らない。非公開リポジトリなら、デプロイキーで読めるようにする。

1. 手元で鍵を作る（`ssh-keygen -t ed25519 -N '' -C docs-press-deploy -f docs-press-deploy`）
2. docs-press のリポジトリの「Settings」→「Deploy keys」に、公開鍵（`docs-press-deploy.pub`）を登録する（「Allow write access」は付けない）
3. 導入先のリポジトリの Secrets の `DOCS_PRESS_SSH_KEY` に、秘密鍵（`docs-press-deploy`）の中身を設定し、手元の鍵のファイルを削除する

- `.gitmodules` の URL は、SSH の形式（`git@github.com:<owner>/docs-press.git`）にする。
- 1 つのデプロイキーは、GitHub の 1 つのリポジトリにしか登録できない。docs-press を複数の導入先で使う場合は、導入先ごとに鍵を作る。
- ほかにも submodule がある場合は、すべて同じ鍵で読める必要がある。

##### ワークフローを置く

導入先のリポジトリに、次の内容の `.github/workflows/publish.yml` を置く。docs-press はリポジトリのルートの `docs-press/` に置く（パスを固定している）。`--documents-directory`、`--s3-prefix`、`has-changes.sh` に渡すパスの値はプロジェクトごとに決める。docs-press 自身の `.github/workflows/ci.yml` も同じ job に検査の job を足したもので、導入先と同じ `./docs-press/...` のパスで実行できるよう、`docs-press/` にシンボリックリンクを置いている。

```yaml
name: Publish

on:
  push:
  pull_request:

permissions:
  contents: read

jobs:
  # 公開に関係するファイルが変わったかを調べる。
  # フォークからの PR では Secrets と OIDC のトークンを使えないので、同じリポジトリのブランチからの PR だけにする
  changes:
    name: Detect changes
    if: >-
      (github.event_name == 'push' && github.ref == 'refs/heads/master') ||
      (github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository)
    runs-on: ubuntu-latest
    outputs:
      publish: ${{ steps.detect.outputs.publish }}
    steps:
      # 比較元のコミットも要るので、履歴をすべて取得する
      - uses: &checkout-action actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - &fetch-docs-press-step
        name: Fetch docs-press
        env:
          DOCS_PRESS_SSH_KEY: ${{ secrets.DOCS_PRESS_SSH_KEY }}
        run: |
          if [ -n "$DOCS_PRESS_SSH_KEY" ]; then
            key_file="$RUNNER_TEMP/docs-press-ssh-key"
            (umask 077; printf '%s\n' "$DOCS_PRESS_SSH_KEY" > "$key_file")
            export GIT_SSH_COMMAND="ssh -i $key_file -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
          fi
          git submodule update --init
      # 公開するフォルダと、docs-press の版（submodule の参照）を調べる
      - id: detect
        env:
          BASE: ${{ github.event_name == 'push' && github.event.before || 'HEAD^1' }}
        run: |
          publish="$(./docs-press/has-changes.sh "$BASE" \
            documents \
            docs-press)"
          echo "publish=$publish" >> "$GITHUB_OUTPUT"

  publish:
    name: Publish documents
    needs: changes
    if: github.event_name == 'push' && github.ref == 'refs/heads/master' && needs.changes.outputs.publish == 'true'
    runs-on: ubuntu-latest
    # IAM ロールで認証する場合に、OIDC のトークンを発行する
    permissions: &publish-permissions
      contents: read
      id-token: write
      # 公開したページの URL を、コミットのステータスに書き込む（PR の画面のチェックの一覧から開けるようにする）
      statuses: write
    # 同じブランチ（PR）の公開を 1 つずつ実行する。実行中の公開は途中で止めない
    concurrency: &publish-concurrency
      group: publish-${{ github.ref }}
      cancel-in-progress: false
    steps:
      - &checkout-step
        uses: *checkout-action
        with:
          persist-credentials: false
      - *fetch-docs-press-step
      - &setup-step
        uses: ./docs-press/.github/composite/setup
      - name: Publish
        # shell を明示すると pipefail で実行される（書かないと pipefail が付かない）
        shell: bash
        env: &publish-environment
          DOCS_PRESS_S3_BUCKET: ${{ vars.DOCS_PRESS_S3_BUCKET }}
          DOCS_PRESS_AWS_REGION: ${{ vars.DOCS_PRESS_AWS_REGION }}
          DOCS_PRESS_AWS_ROLE_ARN: ${{ vars.DOCS_PRESS_AWS_ROLE_ARN }}
          DOCS_PRESS_AWS_ACCESS_KEY_ID: ${{ secrets.DOCS_PRESS_AWS_ACCESS_KEY_ID }}
          DOCS_PRESS_AWS_SECRET_ACCESS_KEY: ${{ secrets.DOCS_PRESS_AWS_SECRET_ACCESS_KEY }}
          DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID: ${{ vars.DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID }}
          DOCS_PRESS_BASE_URL: ${{ vars.DOCS_PRESS_BASE_URL }}
          # job ごとに発行され、job の終わりに無効になるトークン。permissions で許したことだけができる
          DOCS_PRESS_GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: |
          ./docs-press/github-actions-options.ts \
            --documents-directory 'documents' \
            --s3-prefix 'docs/press/main' \
            | ./docs-press/publish.sh

  publish-preview:
    name: Publish preview documents
    needs: changes
    if: github.event_name == 'pull_request' && needs.changes.outputs.publish == 'true'
    runs-on: ubuntu-latest
    permissions: *publish-permissions
    concurrency: *publish-concurrency
    # step の env は publish と同じ一覧なので、PR の番号は job の env で渡す
    env:
      PR_NUMBER: ${{ github.event.pull_request.number }}
    steps:
      - *checkout-step
      - *fetch-docs-press-step
      - *setup-step
      - name: Publish
        shell: bash
        env: *publish-environment
        run: |
          ./docs-press/github-actions-options.ts \
            --documents-directory 'documents' \
            --s3-prefix "docs/press/preview/pr-${PR_NUMBER:?}" \
            | ./docs-press/publish.sh
```

- `--documents-directory` と `--s3-prefix` の意味と、配置先・削除の注意は、「bitbucket-pipelines.yml を置く」と同じ。
- `./docs-press/.github/composite/setup` は、docs-press の実行環境を用意する composite action（複数の step をまとめた部品）。導入先は実行環境の版やキャッシュの設定を知らなくてよい。版は submodule の参照で決まる。
- `github-actions-options.ts` が引数と変数から options の JSON を作り（IAM ロールを使う場合は OIDC のトークンも発行する）、`publish.sh` が依存パッケージを `npm ci` で入れてからビルドして公開する。
- options の `git_service` には、`GITHUB_REPOSITORY` とコミット（PR では PR の先頭のコミット、それ以外では `GITHUB_SHA`）を常に入れる（トークンがなくても）。公開するフォルダの外のファイルへのリンクを、GitHub でそのファイルを表示する URL にするため（「Markdown の解釈」）。
- `DOCS_PRESS_GITHUB_TOKEN` と `DOCS_PRESS_BASE_URL` があれば、公開したページの URL をコミットのステータスに書き込む。PR の画面のチェックの一覧に「ドキュメント（`<prefix>`）」として出て、「Details」をクリックすると公開したページが開く。PR では、GitHub が作ったマージコミットではなく、PR の先頭のコミットに書き込む（PR の画面に出るのはそちらのため）。書き込みに失敗しても、警告（`警告: コミットのステータスを書き込めませんでした:`）を出すだけで、公開は失敗にしない。
- `DOCS_PRESS_GITHUB_TOKEN` に渡す `GITHUB_TOKEN` は、GitHub Actions が job ごとに発行し、job の終わりに無効になる。できるのは job の `permissions` で許したこと（ここでは、読み取り、OIDC のトークンの発行、コミットのステータスの書き込み）だけ。step の中のすべてのプロセスから読めるので、`permissions` に余計な権限を足さない。ステータスを書き込まないなら、`statuses: write` と `DOCS_PRESS_GITHUB_TOKEN` の行を消す。
- 公開の step の `shell: bash` は省かない。省くと `pipefail` が付かず、`github-actions-options.ts` の失敗をパイプが隠す。
- PR の番号は、式（`${{ }}`）を `run` に直接書かず、`env` で渡す。`${PR_NUMBER:?}` は、値が空のときに止めるための書き方。
- `has-changes.sh` は、比較元のコミットから指定したパスが変わったかを調べる。GitHub Actions の `paths:` はワークフロー全体の条件なので、docs-press 自身の `ci.yml` では検査を動かしたまま公開だけを絞れない。導入先も同じ構成にしている。公開に関係ない push や PR でも `changes` の job は動き、公開の job は skip と表示される。
- 比較できないとき（force push の後など）は、変わったものとして公開する。指定したパスが HEAD になければ、エラーで止まる（書き間違いで公開が黙って止まるのを防ぐため）。**対象のパスを消すときは、同じコミットで `has-changes.sh` の引数からも消す。**
- アクションは、タグではなくコミットの SHA で固定する。タグは付け替えられるため。版を上げるときは、リリースのタグが指すコミットの SHA に書き換え、コメントの版も直す。
- PR のワークフローは、マージ先のブランチを取り込んだコミット（`refs/pull/<PR 番号>/merge`）でビルドされる。プレビューは「マージしたらこうなる」という表示になる。
- PR を閉じてもプレビューは自動では消えない。S3 のライフサイクルルールで消す（「PR ごとのプレビュー」と同じ）。

#### 手元から公開する

CI を通さずに、手元から S3 に公開する。公開の仕組みを試すときなどに使う。IAM ユーザーのアクセスキーが要る（IAM ロールは、引き受けるための OIDC のトークンが手元にないので使えない）。jq を使う。

1. 雛形をリポジトリのルートに `.env` としてコピーし、公開先の環境と認証情報を書く。変数の名前と意味は「Repository variables を設定する」と同じ。

   ```bash
   cp docs-press/.env.example .env
   ```

2. `.env` を、リポジトリの `.gitignore` に追加する。
3. 次のコマンドで公開する。

```bash
./docs-press/local-s3-options.sh --documents-directory 'documents' --s3-prefix 'docs/press/local' \
  | ./docs-press/docker_run.sh build
```

- `local-s3-options.sh` が `.env` と引数から options の JSON を作り、`docker_run.sh build` がビルドして公開する。
- `DOCS_PRESS_CLOUDFRONT_DISTRIBUTION_ID` と `DOCS_PRESS_BASE_URL` は任意。`DOCS_PRESS_AWS_ROLE_ARN` と `DOCS_PRESS_BITBUCKET_ACCESS_TOKEN` は読まない（ビルドステータスは書き込まない）。options に `git_service` を入れないので、公開するフォルダの外のファイルへのリンクは文字だけになる。
- `.env` はシェルとして実行せず、`KEY=VALUE` の行だけを読む。値の後ろにコメント（`# …`）を書くと、値の一部になる。手元の環境変数は見ない。
- 公開するのは、手元のフォルダの今の中身（コミットしていない変更も含む）。prefix の下にあって今回の公開に含まれないファイルは削除するので、master（`docs/press/main`）やプレビューとは別の prefix（例：`docs/press/local`）にする。
- 公開した後、`https://<ドメイン>/docs/press/local/index.html` を開いて確かめる。

## カスタマイズ

### front matter

md の先頭に front matter を書くと、サイドバーとヘッダーでの表示名と並び順を指定できる。

```markdown
---
title: 注文API
order: 10
---

# 注文API
```

| 項目 | 決め方 | 指定がない場合 |
|---|---|---|
| ページのタイトル | front matter の `title` | ファイル名（拡張子 `.md` を除く） |
| ページの並び順 | front matter の `order`（数値の小さい順） | ファイル名の昇順 |
| セクション名 | フォルダ内の `index.md` の `title` | フォルダ名 |
| セクションの並び順 | フォルダ内の `index.md` の `order` | フォルダ名の昇順 |
| サイトのタイトル | 公開するフォルダの直下の `index.md` の `title` | `Documents` |

- `order` を指定したものが先に並び、指定のないものはその後にファイル名順で並ぶ。ページとセクションは同じ規則で混ぜて並べる。
- 見出し（H1）はタイトルに使わない。
- フォルダは 1 つのセクションになり、多段のフォルダは入れ子のセクションになる。
- `index.md` はそのフォルダのセクションのトップページになる（セクション名をクリックすると開く）。ページの一覧には含まれない。
- 公開するフォルダの直下の `index.md` は、サイトのトップページになる。ない場合、トップページ（`/`）は 404 になる。
- front matter が YAML（YAML Ain't Markup Language）として壊れている場合は、警告を出したうえで front matter なしとして扱う。
- front matter に `search: false` を書いたページは、検索の対象から外れる。

### サイトの設定

公開するフォルダの直下に `_settings.yaml` を置くと、サイトの表示を設定できる（ファイル自体は公開しない）。ファイルも、各項目も省ける。省いた項目は既定の表示になる。

```yaml
navigation:
  items:
    - path: overview.md
      text: はじめに
    - path: api
    - path: api/order
      text: 注文API
outline:
  deepest_heading_level: 4
```

- 次の場合は、エラーにして build を止める：YAML として壊れている、形が違う（未知のキー、値の型や範囲の誤りなど）。各項目に固有の誤りは、項目ごとの説明を参照。
- dev では、`_settings.yaml` の変更がすぐ反映される。誤りがあるとエラーをログに出し、直すまで前の状態のまま表示する。

#### navigation（ヘッダーの項目）

ヘッダーに出す項目を指定する。省くか、`items` を空にすると、1 階層目の項目（ページとセクション）を、サイドバーと同じ順で出す。

| 項目 | 必須 | 内容 |
|---|---|---|
| `navigation.items` | | ヘッダーの項目。書いた項目だけを、書いた順に出す |
| `navigation.items[].path` | ○ | 公開するフォルダからの相対パス。フォルダ（深い階層も可）か md のページ。区切りは `/` |
| `navigation.items[].text` | | ヘッダーとサイドバーの見出しに出す名前。省くと、サイドバーと同じ名前（`title`、なければファイル名・フォルダ名） |

- サイドバーには、開いているページを含む項目の中だけを出す。どの項目にも含まれないページには、そのページの 1 階層目の中を出す。
- 範囲が重なる項目（`api` と `api/order`）では、パスの長い方を優先する（サイドバーと、ヘッダーの選択中の表示）。
- 次の場合も、エラーにして build を止める：パスが見つからない・公開されない・md 以外のファイル・ページのないフォルダ・`index.md`、同じパスを 2 回書いた。

#### outline（ページの右の目次）

| 項目 | 必須 | 内容 |
|---|---|---|
| `outline.deepest_heading_level` | | 目次に出す、いちばん深い見出しの階層（1〜6 の整数）。h1 からこの階層までを出す。省くと 6（h1〜h6 のすべて） |

- 書いた見出しは、h1 も含めて目次に出す（VitePress の既定は h2 だけ）。
- ページごとに変えるときは、そのページの front matter に VitePress の `outline` を書く（例：`outline: [2, 3]` で h2〜h3、`outline: false` で目次を出さない）。front matter の指定は `_settings.yaml` より優先する。

## Markdown の解釈

- 地の文やインラインコードの `{{ }}`、`<OrderId>` のようなタグに見える文字列は、書いたとおりの文字として表示する。
- `<br>`、`<details>` などの HTML のタグは、HTML として表示する。md の中で Vue のコンポーネントは使えない。
- ```` ```mermaid ```` と ```` ```d2 ```` のコードブロックは、図として表示する。
- 公開するフォルダの外にある、リポジトリの中のファイル（ソースコードなど）への相対リンク（`[注文の実装](../../src/order.ts)`）は、Bitbucket や GitHub でそのファイルを表示する URL にする（例：`https://bitbucket.org/<ワークスペース>/<リポジトリ>/src/<コミット>/src/order.ts`）。ブランチではなくビルドしたコミットを指すので、後からソースが変わってもドキュメントと食い違わず、ブランチを消してもリンクは切れない。`#lines-10`（Bitbucket）や `#L10`（GitHub）のような行の指定は、そのまま付ける。
  - options に `git_service` がない（ローカルの build や dev）ときは URL を作れないので、警告を出し、リンクを外して文字だけを出す。
  - リポジトリの外を指すリンクと、リンク先がないリンクは書き換えず、リンク切れとしてビルドを止める。画像（`![](...)`）は対象にしない。
- シンボリックリンクは、リポジトリの中を指すものだけをたどり、リンク先の中身を公開する。リポジトリの外を指すもの、リンク先がないもの、自分自身や上の階層のフォルダを指すものは、警告を出して公開しない。リンクを置いたページの中の相対リンクは、リンクを置いた場所を基準に解決される（リンク先の場所ではない）。`dev` では、たどったリンク先の中の変更も監視して、すぐ反映する。

## コメント

公開したページの本文の文字列を選択して、レビューのコメントを付けられる。

1. 本文の文字列を選択して、出てきた「コメント」のボタンを押す。
2. 右のパネルに本文を入力して、保存する。コメントした箇所には、本文に印が付く（印をクリックするとパネルでそのコメントを開き、パネルの引用をクリックすると本文のその箇所へ移る）。
3. ヘッダーの「コメント」のボタンでパネルを開き、「Markdown」か「JSON」のボタンで、サイト全体のコメントをダウンロードして、他の人に共有する。

どのページにいくつコメントがあるかは、次の 3 か所で分かる。数は吹き出しの形で出す。

- ヘッダーの右端に、サイト全体の数を出す。クリックすると、パネルを「全ページ」のタブで開く。
- 左のサイドバーの項目の横に数を出す。フォルダには、中のすべてのページの合計を枠線だけの吹き出しで出す（閉じたフォルダの中のコメントにも気付けるようにするため）。ただし、サイドバーの 1 行目のセクションには出さない（中のページがすぐ下に並ぶため）。
- パネルの「全ページ」のタブに、コメントのあるページを「表示名（パス）」と数で一覧に出す。表示名はサイドバーやヘッダーと同じ名前。クリックするとそのページへ移る。サイドバーにないページ（名前を変えた・消したページなど）のコメントも、ここに出る。

- コメントはブラウザの localStorage に保存する。サーバーには送らないので、他の人のコメントは画面に出ない。ブラウザのデータを消すとコメントも消えるので、残したいものはダウンロードしておく。
- サイトの `base` ごとに別々に保存する。本番と PR（Pull Request）ごとのプレビューでは、コメントを共有しない。
- コメントを付けた箇所は、選択した文字列とその前後の文字列で覚える。本文を修正しても、選択した文字列が残っていれば同じ箇所に印が付く。残っていなければ、パネルに「本文の該当箇所が見つかりません」と出す（コメントは消えない）。
- 図の中の文字列にはコメントを付けられない。
- 印は CSS Custom Highlight API で付ける。この API がないブラウザでは、印だけが出ない。
- サイドバーの数は、VitePress の標準テーマのサイドバーの DOM に属性を付けて出している（`.vitepress/theme/comments/sidebar-comment-counts.ts`）。VitePress を更新したら、数が出ることを確かめる。
- 投稿者の名前、コメントの編集、ダウンロードしたファイルの取り込みには対応していない。

## 開発

設計の資料は `documents/design/` を参照。

コマンドは、導入先のリポジトリのルートで実行する。

```bash
./docs-press/docker_run.sh lint                                     # ESLint と型チェック（tsc --noEmit）
./docs-press/docker_run.sh test                                     # テスト（tests/ の *.test.ts）
./docs-press/docker_run.sh audit                                    # 依存パッケージの検査（署名と npm audit）
./docs-press/docker_run.sh shell                                    # コンテナの中でシェルを開く
```

### 仕組み

- `docker/Dockerfile` のイメージの `/opt/docs-press/node_modules` に依存パッケージを入れ、docs-press のソースを `/opt/docs-press/app` にマウントする。Node は親のフォルダへ順に `node_modules` を探すので、手元に `node_modules` がなくても動く。
- 導入先のリポジトリは `/work` にマウントする。
- `src/main.ts` が入り口。options の `documents_directory` の中身を作業フォルダ（`.work/documents/`）にコピーしてから、VitePress でビルドする（`.work/dist/`）。出力は公開先（`src/web-publisher/`）が公開する（`local` は出力先にコピーし、`s3` は S3 にアップロードする）。VitePress の `base` は公開先が決める（`s3` は `/<prefix>/`、`local` は `/`。`local` は `build` の `--publish_base_path` で変えられる）。作業フォルダにコピーするのは、Vite が既定で、プロジェクトの外のファイルの配信などを制限するため。
- S3 の公開先（`src/web-publisher/s3-publisher.ts`）は、options の認証情報だけを使う。AWS SDK は `AWS_*` の環境変数や `~/.aws/` の設定をあちこちで読むので、公開の間はそれらを取り除く。Pipelines の変数も `DOCS_PRESS_` で始まるものだけを読む。導入先のプロジェクト自身のデプロイなどで、別の AWS アカウントの値を使っていても混ざらないようにするため。
- コピーするときに、作業フォルダの md の front matter を直す。YAML として壊れているものは警告を出して取り除き（VitePress は壊れた front matter でビルドが失敗するため）、`title: 2026` のような文字列以外の title は文字列にする。元の md は変えない。
- サイドバーは `vitepress-sidebar` で作り、並び順の規則などの足りない部分を `src/site/build-sidebar.ts` で補う。
- ヘッダーには 1 階層目の項目（ページとセクション）を出し、サイドバーには開いているページが属する 1 階層目の中だけを出す。`src/site/build-navigation.ts` が、`build-sidebar.ts` の作るサイドバーの木を分けて、`themeConfig.nav` とパスをキーにした複数のサイドバーを作る。
- `_settings.yaml` があれば、ヘッダーの項目と目次の深さは設定したものにする（`src/site/read-site-settings.ts` が読み、`.vitepress/config.ts` が `themeConfig.nav` と `themeConfig.outline` にする）。名前が `_` で始まるので公開するフォルダのコピーには含めず、作業フォルダの `.work/settings.yaml`（VitePress の `srcDir` の外）に別にコピーする。設定の誤りは、build と dev が VitePress を動かす前に知らせる。
- 標準テーマのレイアウトを `.vitepress/theme/layout.css` で調整している（縦のスクロールバーの領域を常に空け、ページを移ってもサイドバーが左右にずれないようにする。ヘッダーの項目を左・検索を右に置く。前と次のページへのリンクを、本文が短いときも画面の下の方に出す）。
- `dev` は公開するフォルダの変更を作業フォルダに反映し続ける。サイトの構成が変わったとき（ページの追加・削除、`title`・`order`・`_settings.yaml` の変更など）は、開発サーバーを作り直す。
- `dev` の開発サーバーが配信するファイルは、作業フォルダ、`.vitepress/`、`src/`、`node_modules/` の中に限る（`src/site/restrict-served-files-plugin.ts`）。VitePress の既定では導入先のリポジトリのルート全体を配信でき、認証情報を含みうる options の JSON や `.git/` も読めてしまうため。
- md の ```` ```mermaid ```` と ```` ```d2 ```` のコードブロックは、`src/markdown/diagram-fence-plugin.ts`（markdown-it のプラグイン）が Vue のコンポーネントに置き換え、ブラウザで図にする（`.vitepress/theme/diagrams/`）。Mermaid と D2.js は大きいので、図を含むページを開いたときに初めて読み込む。どちらも配布されている 1 ファイル版を、加工せずに出力の `assets/` に置く（Vite でまとめ直すと、ビルドが 40 秒ほど延びるため）。
- URL の `#` が指す見出しを開いたとき、上の図や画像が後から描画されて見出しが下に押し出されないよう、本文の高さが変わるたびに見出しへスクロールし直す（`.vitepress/theme/anchor-scroll/`）。利用者がスクロールなどを始めたら、その操作を優先してやめる。
- 全文検索は VitePress の標準のローカル検索（MiniSearch）。日本語は `Intl.Segmenter` で語に分けて索引を作り、空白で区切った語を AND で検索する（`src/search/local-search-options.ts`）。
- 地の文やインラインコードの `{{ }}` とタグに見える文字列は、`src/markdown/escape-vue-template-plugin.ts`（markdown-it のプラグイン）が文字として出す。VitePress は md から作った HTML を Vue のテンプレートとして扱うので、そのままでは `{{ orderId }}` が消え、`<OrderId>` でビルドが失敗するため。
- 行の末尾の `{...}` は、書いたとおりの文字として出す（`src/markdown/attrs-options.ts` で、VitePress が既定で入れる markdown-it-attrs を使わない）。そのままでは `{...}` が直前の要素の HTML の属性になって文字が消え、`{1 + 1}` のように属性として成り立たないものではビルドが失敗するため。md で `{.class}` や `{#id}` を付ける書き方はできない。
- 公開するフォルダの外のファイルへのリンクは、`src/markdown/source-file-link-plugin.ts`（markdown-it のプラグイン）が書き換える。外のファイルはサイトのページにならず、そのままでは VitePress がリンク切れとしてビルドを止めるため。URL を作るのに使う値（公開するフォルダ、リポジトリのルート、options の `git_service` から作った URL）は、build と dev が `.work/source-file-link.json` に書き、`.vitepress/config.ts` が読んでプラグインに渡す。
- docs-press 自身の文書は `documents/` にある。README はシンボリックリンク（`documents/docs_press_readme.md`）で載せている。
- 確認用のサンプルの md がある。`documents_directory` にフォルダを直接指定して build すると確かめられる。

  | フォルダ | 確かめること |
  |---|---|
  | `samples/sidebar/` | サイドバーの並びと、壊れた front matter などの扱い。ドキュメントのルートとして使う前提なので、`documents/` の外に置いている |
  | `documents/samples/comments/` | 選択したテキストへのコメント、再読み込み後の印の復元、ダウンロード |
  | `documents/samples/diagrams/` | Mermaid と D2 の描画、構文エラーの表示、図のないページで読み込まないこと |
  | `documents/samples/search/` | 日本語の検索。期待する結果は `expected-results.md`（`search/` を直接指定したときのもの） |
  | `documents/samples/source-file-link/` | 公開するフォルダの外のファイルへのリンクを、Bitbucket や GitHub でそのファイルを表示する URL に置き換えること。リンク先の 1 つは `samples/source-file-link/` にある |
  | `documents/samples/vue-template/` | `{{ }}`、行の末尾の `{...}`、タグに見える文字列を、書いたとおりの文字として表示すること |
- 依存パッケージの版は `package.json` で固定し、`package-lock.json` を git 管理する。`package-lock.json` を変えると、次の実行でイメージが作り直される。

### テスト

`./docs-press/docker_run.sh test` で実行する（Bitbucket Pipelines と GitHub Actions では、lint、依存パッケージの検査と並べて実行する）。

- テストは `tests/` に、`src/` と同じフォルダ構成で置く（`src/site/build-sidebar.ts` のテストは `tests/site/build-sidebar.test.ts`）。
- Node に組み込みの `node:test` で書き、TypeScript のまま実行する（Node の型の除去を使う）。テストのファイルは別々のプロセスで実行されるので、カレントディレクトリを変えても、ほかのファイルのテストには影響しない。
- ファイルを読み書きするテストは、一時フォルダ（`tests/helpers/temporary-directory.ts`）を使う。作業フォルダ（`.work/`）は使わない。
- S3、CloudFront、STS（Security Token Service）への通信は `aws-sdk-client-mock` で、Bitbucket と GitHub の API への通信は `fetch` を差し替えて、GitHub Actions の OIDC のトークンの発行はテストの中で立てた HTTP サーバーで確かめる。AWS、Bitbucket、GitHub には接続しない。
- md の変換のテストは、`.vitepress/config.ts` と同じプラグインを入れた VitePress の markdown-it（`tests/helpers/markdown-renderer.ts`）で確かめる。
- `main.ts`、`bitbucket-pipelines-options.ts`、`github-actions-options.ts`、`has-changes.sh`、`npm-audit-check.ts` は、別のプロセスとして実行して、終了コードと出力を確かめる。
- テストを実行するイメージ（`node:24-slim`）には git がないので、`has-changes.sh` のテストは偽物の `git` で分岐を確かめる。
- 既知の未対応は `todo` のテストにしている（失敗しても全体は失敗にならない）。

### 依存パッケージの検査

`./docs-press/docker_run.sh audit` で実行する（Bitbucket Pipelines と GitHub Actions では、lint、テストと並べて実行し、master では失敗すると公開しない）。

- `npm audit signatures`：入れたパッケージのレジストリの署名と、provenance（どのリポジトリのどの CI（Continuous Integration）でビルドされたかの証明）を確かめる。CI を通さずに公開された版などに気付くため。
- `npm audit`：既知の脆弱性を、重要度（low〜critical）を問わず確かめる。結果は `npm-audit-check.ts` が判定し、例外のリスト（`npm-audit-allowlist.json`）にない指摘が 1 件でもあれば失敗する。
  - 新しい指摘が出たら、版を上げて直すか、影響がないことを確かめて例外のリストに入れる。例外には、advisory の ID（GHSA-xxxx-xxxx-xxxx）、パッケージ名、影響がない理由を書く。
  - 指摘されなくなった例外も失敗にする。版を上げて直ったら、例外のリストから消す。
  - 今の例外は、vitepress 1.6.4 が依存する vite 5.4 系・esbuild の開発サーバーの問題（仮想モジュールへのコードの注入（GHSA-p4f5-76q4-ffq7）は、`src/site/escape-virtual-module-ids-plugin.ts` で塞いだうえで例外にしている）と、vitepress-sidebar と開発用のツールが依存する glob・minimatch の問題（外部の入力を渡さず、signal、絶対パスの ignore、minimatch.escape() も使わない）。vitepress や vitepress-sidebar の版を上げたら、消せるものがないか確かめる。
- `npm-audit-check.ts` は Node の組み込みのモジュールだけで書いている。依存を検査する仕組み自体が、乗っ取られうる依存パッケージを持たないようにするため。
- 依存パッケージの install script（`postinstall` など）は、`.npmrc` の `ignore-scripts=true` で実行しない。乗っ取られたパッケージの多くは、install script で悪意のあるコードを動かすため。

### 依存パッケージを変える

`package.json` を編集してから、docs-press のフォルダで次を実行して `package-lock.json` を更新する（`node_modules` は作らない）。

```bash
docker run --rm --user "$(id -u):$(id -g)" --env HOME=/tmp --volume "$PWD:/w" --workdir /w node:24-slim \
  npm install --package-lock-only --no-audit --no-fund
```

- 新しく加える依存パッケージが install script を持つ場合は、`.npmrc` の `ignore-scripts=true` のまま動くかを確かめる。
- 依存パッケージを変えたら、`./docs-press/docker_run.sh audit` で検査する。
- TypeScript は 6.0 系にする。typescript-eslint 8.72.0 が対応する TypeScript は `<6.1.0` で、7.0（Go で書き直された版）には対応していないため。
- ESLint の設定ファイル（`eslint.config.ts`）を読み込むために `jiti` が要る。
- `vite` は `vitepress` が使う版と同じにする（`preview` で Vite の preview を直接使うため）。
- `mermaid` と `@terrastruct/d2` は、配布ファイル（`mermaid/dist/mermaid.min.js` と `@terrastruct/d2` の `dist/browser/index.js`）を `?url` で読む。版を上げたら、ファイルの場所が変わっていないかと、`.vitepress/config.ts` の `optimizeDeps.exclude` の名前が import の文字列と一致しているかを確かめる。
