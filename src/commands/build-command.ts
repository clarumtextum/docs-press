// build：公開するフォルダを作業フォルダにコピーし、VitePress でビルドして、公開先に出力する。
// options の git_service に access_token があれば、公開したページの URL を知らせる（Bitbucket のビルドステータスなど）。
import { build } from 'vitepress';
import { copyDocuments } from '../documents/copy-documents.ts';
import { copySiteSettings } from '../documents/copy-site-settings.ts';
import { resolveDocumentsDirectory } from '../documents/resolve-documents-directory.ts';
import { DocsPressError } from '../errors/docs-press-error.ts';
import { createGitService } from '../git-service/git-service.ts';
import { logInfo, logWarning } from '../log/log.ts';
import { writeSourceFileLinkSettings } from '../markdown/source-file-link-settings.ts';
import { readOptionsFromStandardInput } from '../options/read-options.ts';
import { buildNavigation } from '../site/build-navigation.ts';
import { readSiteSettings } from '../site/read-site-settings.ts';
import { createWebPublisher } from '../web-publisher/web-publisher.ts';
import {
  APP_DIRECTORY,
  WORK_DOCUMENTS_DIRECTORY,
  WORK_OUTPUT_DIRECTORY,
  WORK_SITE_SETTINGS_FILE,
  WORK_SOURCE_FILE_LINK_SETTINGS_FILE,
} from '../work-directory/work-directories.ts';

/**
 * build コマンド。公開するフォルダを作業フォルダにコピーしてサイトをビルドし、公開先に公開する。
 *
 * @param publishBasePathArgument コマンドの引数で指定された、サイトを配信する URL のパス（VitePress の base）。local の公開先でだけ指定できる。指定がなければ null
 * @throws DocsPressError local 以外の公開先で publishBasePathArgument が指定された場合
 */
export async function runBuildCommand(
  publishBasePathArgument: string | null,
): Promise<void>
{
  const options = readOptionsFromStandardInput();
  const documentsDirectory = resolveDocumentsDirectory(options.documents_directory);
  // 公開先と知らせる先の options の誤りは、時間のかかるビルドの前に知らせる
  const webPublisher = createWebPublisher(options.web_publisher, documentsDirectory);
  const gitService = createGitService(options.git_service);
  if (publishBasePathArgument !== null && options.web_publisher.type !== 'local') {
    throw new DocsPressError(`--publish_base_path は local の公開先でだけ指定できます（指定された公開先: ${options.web_publisher.type}）`);
  }

  logInfo(`作業フォルダにコピーしています: ${options.documents_directory}`);
  copyDocuments(documentsDirectory, WORK_DOCUMENTS_DIRECTORY);
  copySiteSettings(documentsDirectory, WORK_SITE_SETTINGS_FILE);
  writeSourceFileLinkSettings(WORK_SOURCE_FILE_LINK_SETTINGS_FILE, documentsDirectory, gitService);
  // サイトの設定の誤りは、VitePress の設定（.vitepress/config.ts）の中で投げると VitePress のエラーに包まれて読みにくいので、
  // ビルドの前にここで知らせる
  buildNavigation(WORK_DOCUMENTS_DIRECTORY, readSiteSettings(WORK_SITE_SETTINGS_FILE).navigation.items);
  // base は公開先が決める（S3 では prefix の下に置くため）。local の出力を別の場所に置くときは、引数で指定する
  await build(APP_DIRECTORY, { base: publishBasePathArgument ?? webPublisher.base });
  const publishedUrl = await webPublisher.publish(WORK_OUTPUT_DIRECTORY);
  if (gitService?.canReportPublishedUrl !== true) {
    return;
  }
  if (publishedUrl === null) {
    logWarning('公開したページの URL が分からないので、git_service には知らせません（S3 の公開先なら base_url を指定してください）');
    return;
  }
  await gitService.reportPublishedUrl(publishedUrl);
}
