// ESLint の設定。方針は documents/design/poc-plan.md の §2.2 を参照。
import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    // VitePress のキャッシュとビルドの出力、作業フォルダは対象にしない。
    // docs-press/ は、導入先と同じパスで実行するためのシンボリックリンク（リンク先を検査するので、二重に検査しない）
    ignores: [
      '.vitepress/cache/',
      '.vitepress/dist/',
      '.work/',
      'documents/_publish_docs_press/',
      'docs-press/',
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // const に代入する形の関数を禁止し、function 宣言にそろえる（巻き上げで「概要 → 詳細」の順に書けるようにするため）
      'func-style': [
        'error',
        'declaration',
      ],
      // 下で定義した関数を上から呼ぶこと（「概要 → 詳細」の順）は許可する
      '@typescript-eslint/no-use-before-define': [
        'error',
        {
          functions: false,
        },
      ],
      // object 型は中身の形を捨てるので、項目名の誤りを tsc で見つけられず、定義元にも飛べなくなる。
      // 形の分かっているものはその型（zod のスキーマから作った型など）、分からないものは unknown にする
      '@typescript-eslint/no-restricted-types': [
        'error',
        {
          types: {
            object: '中身の形を表す型（zod のスキーマから作った型など）か、unknown を使ってください',
          },
        },
      ],
      // as による型の決めつけを禁止する（as const は許される）。値の形を確かめないまま型を付けると、tsc が誤りを見つけられなくなるため。
      // 形の確かめは、型ガード（instanceof、zod のスキーマなど）で行う
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        {
          assertionStyle: 'never',
        },
      ],
      // 文字列はシングルクオートにそろえる。
      // ダブルクオートは中にシングルクオートを含むとき（エスケープを避けるため）だけ許す。
      // バッククオートは ${} の埋め込み・改行・タグ付きテンプレートなど、テンプレートリテラルが要るときだけ許す
      quotes: [
        'error',
        'single',
        {
          avoidEscape: true,
          allowTemplateLiterals: false,
        },
      ],
    },
  },
);
