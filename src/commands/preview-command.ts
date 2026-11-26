// preview：build で出力したフォルダを配信する。
// VitePress の serve は設定の outDir しか配信できないので、出力先を配信できる Vite の preview を使う。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { preview } from 'vite';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { logInfo } from '../log/log.ts';

/**
 * preview コマンド。build で出力したフォルダを、本番と同じ base で配信する。
 *
 * @param directory 配信するフォルダ。カレントディレクトリからの相対パス
 * @param port コンテナの中で待ち受けるポート
 * @param base 配信する URL のパス。build で指定した --publish_base_path とそろえる。
 */
export async function runPreviewCommand(
  directory: string,
  port: number,
  base: string,
): Promise<void>
{
  const absolutePath = resolve(directory);
  if (!existsSync(absolutePath)) {
    throw new DocsPressError(`${directory} がありません。先に build を実行してください`);
  }
  await preview({
    root: absolutePath,
    configFile: false,
    base,
    // 存在しないページに index.html を返さない（静的なファイルとして配信したときと同じく 404 にする）
    appType: 'mpa',
    build: { outDir: absolutePath },
    preview: { host: '0.0.0.0', port, strictPort: true },
    logLevel: 'warn',
  });
  logInfo(`http://localhost:${port}${base} で配信します（止めるときは Ctrl+C）`);
}
