// options の JSON のトップレベルの形。
// web_publisher.<type> と git_service.<type> の中身は、各実装が自分のスキーマで検証する（S3 の設定を読むのは S3 の公開先だけにするため）。
import * as z from 'zod';
import { nonEmptyString, optionalValue } from './parse-options.ts';

export const docsPressOptionsSchema = z.strictObject({
  /**
   * 公開するフォルダ。カレントディレクトリ（導入先のリポジトリのルート）からの相対パス
   */
  documents_directory: nonEmptyString(),
  web_publisher: z.looseObject({
    type: nonEmptyString(),
  }),
  /**
   * ドキュメントを管理している Git のサービス（Bitbucket のビルドステータスへの通知など）。任意で、なければ null
   */
  git_service: optionalValue(
    z.looseObject({
      type: nonEmptyString(),
    }),
  ),
});

export type DocsPressOptions = z.infer<typeof docsPressOptionsSchema>;
/**
 * options の JSON に書く形（検証・変換の前）。options の JSON を作る側（bitbucket-pipelines-options.ts、github-actions-options.ts）が使う
 */
export type DocsPressOptionsInput = z.input<typeof docsPressOptionsSchema>;
