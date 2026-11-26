#!/usr/bin/env node
// npm audit の結果（--json）を標準入力で受け取り、例外のリストにない指摘が 1 件でもあれば失敗する。
//
// 使い方（docs-press のフォルダで実行する）:
//   (npm audit --json || true) | ./npm-audit-check.ts --allowlist npm-audit-allowlist.json
//
// npm audit は指摘があると終了コードが 0 でないので、終了コードは捨て、成否はこのスクリプトが結果の JSON で判定する。
//
// - 重要度（low、moderate、high、critical）は問わない。指摘はすべて、直すか、理由を書いて例外のリストに入れる。
// - 例外は advisory の ID（GHSA-xxxx-xxxx-xxxx）で指定する。同じパッケージでも、新しい advisory が出れば失敗する。
// - 指摘されなくなった例外も失敗にする。版を上げて直ったものを消し忘れ、例外のリストが古くならないようにするため。
// - npm audit が失敗した（レジストリに接続できないなど）ときは、結果を確かめられないので失敗にする。
//
// Node の組み込みのモジュールだけを使う。依存を検査するスクリプト自体が、依存パッケージを実行しないようにするため。
import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { parseArgs } from 'node:util';

/**
 * advisory の URL（https://github.com/advisories/GHSA-xxxx-xxxx-xxxx）の最後の部分が ID
 */
const ADVISORY_ID_PATTERN = /\/(GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4})$/;
const ALLOWLIST_FIELDS = [
  'id',
  'package',
  'reason',
];

type Advisory = {
  id: string;
  package: string;
  severity: string;
  title: string;
  url: string;
};
type AllowedAdvisory = {
  id: string;
  package: string;
  reason: string;
};

await main();

/**
 * 標準入力の npm audit の結果を、例外のリストと照らし合わせる。許可していない指摘か、もう指摘されない例外があれば、エラーで終わる。
 */
async function main(): Promise<void> {
  const allowlistPath = parseArguments();
  if (process.stdin.isTTY) {
    fail('npm audit の結果を標準入力で渡してください（例：(npm audit --json || true) | ./npm-audit-check.ts --allowlist npm-audit-allowlist.json）');
  }
  // readFileSync(0) は、標準入力が non-blocking のパイプのとき（docker run --tty など）に EAGAIN で失敗するので、ストリームとして読む
  const advisories = reportedAdvisories(await text(process.stdin));
  const allowlist = readAllowlist(allowlistPath);
  const problems = [...unallowedProblems(advisories, allowlist), ...staleProblems(advisories, allowlist)];
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    fail(`npm audit の確認で ${problems.length} 件の問題があります（${allowlistPath} の例外 ${allowlist.length} 件を除く）`);
  }
  console.log(`npm audit: 例外のリスト（${allowlistPath}）の ${allowlist.length} 件のほかに、指摘はありません`);
}

/**
 * コマンドの引数を読む。
 *
 * @returns 例外のリストの JSON のパス（--allowlist）
 */
function parseArguments(): string {
  const { values } = parseArgs({ options: { allowlist: { type: 'string' } } });
  if (values.allowlist === undefined) {
    fail('--allowlist（例外のリストの JSON のパス）を指定してください');
  }
  return values.allowlist;
}

/**
 * 指摘された advisory を、ID ごとに 1 件にして返す。
 * 間接的に影響を受けるパッケージ（via が文字列のもの）は、元の advisory と同じものなので数えない
 *
 * @param content npm audit --json の出力
 */
function reportedAdvisories(
  content: string,
): Advisory[]
{
  const report = parseJson(content, 'npm audit の結果');
  if (!isObject(report) || !isObject(report['vulnerabilities'])) {
    fail(`npm audit の結果を読めません（npm audit が失敗した可能性があります）: ${content.slice(0, 500)}`);
  }
  const advisories = new Map<string, Advisory>();
  for (const vulnerability of Object.values(report['vulnerabilities'])) {
    const via = isObject(vulnerability) && Array.isArray(vulnerability['via']) ? vulnerability['via'] : [];
    for (const advisory of via.filter(isObject).map(toAdvisory)) {
      advisories.set(advisory.id, advisory);
    }
  }
  return [...advisories.values()];
}

/**
 * npm audit の結果の 1 件を、advisory の情報（ID・パッケージ・重大度・題名・URL）にする。
 *
 * @param via npm audit の結果の vulnerabilities.<パッケージ>.via の 1 件（advisory の内容を持つもの）
 */
function toAdvisory(
  via: Record<string, unknown>,
): Advisory
{
  const url = String(via['url'] ?? '');
  const id = ADVISORY_ID_PATTERN.exec(url)?.[1];
  if (id === undefined) {
    fail(`advisory の ID を URL から読めません: ${JSON.stringify(via)}`);
  }
  return { id, package: String(via['name']), severity: String(via['severity']), title: String(via['title']), url };
}

/**
 * 例外のリストの JSON を読み、各項目に必要な値がそろっているかを確かめる。
 *
 * @param path 例外のリストの JSON のパス
 */
function readAllowlist(
  path: string,
): AllowedAdvisory[]
{
  const allowlist = parseJson(readFileSync(path, 'utf8'), path);
  if (!Array.isArray(allowlist)) {
    fail(`${path} は配列にしてください`);
  }
  const invalid = allowlist.filter(
    (entry) => !isObject(entry) || !ALLOWLIST_FIELDS.every((field) => typeof entry[field] === 'string' && entry[field] !== ''),
  );
  if (invalid.length > 0) {
    fail(`${path} の各項目には ${ALLOWLIST_FIELDS.join('、')} を文字列で書いてください: ${JSON.stringify(invalid)}`);
  }
  const ids = allowlist.map((entry: AllowedAdvisory) => entry.id);
  const duplicated = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicated.length > 0) {
    fail(`${path} に同じ ID が複数あります: ${duplicated.join(', ')}`);
  }
  return allowlist;
}

/**
 * 例外のリストにないもの。ID が同じでもパッケージが違えば、別の指摘として扱う（ID の書き間違いに気付けるようにするため）
 *
 * @param advisories 指摘された advisory
 * @param allowlist 例外のリスト
 * @returns 表示するメッセージ。1 件につき 1 行
 */
function unallowedProblems(
  advisories: Advisory[],
  allowlist: AllowedAdvisory[],
): string[]
{
  return advisories
    .filter((advisory) => !allowlist.some((entry) => entry.id === advisory.id && entry.package === advisory.package))
    .map((advisory) => `指摘: [${advisory.severity}] ${advisory.package} ${advisory.id} ${advisory.title}（${advisory.url}）`);
}

/**
 * 例外のリストにあるのに、指摘されなくなったもの。
 *
 * @param advisories 指摘された advisory
 * @param allowlist 例外のリスト
 * @returns 表示するメッセージ。1 件につき 1 行
 */
function staleProblems(
  advisories: Advisory[],
  allowlist: AllowedAdvisory[],
): string[]
{
  return allowlist
    .filter((entry) => !advisories.some((advisory) => advisory.id === entry.id && advisory.package === entry.package))
    .map((entry) => `指摘されなくなった例外（例外のリストから消してください）: ${entry.package} ${entry.id}`);
}

/**
 * 文字列を JSON として読む。読めなければエラーで終わる。
 *
 * @param content JSON の文字列
 * @param name エラーメッセージに出す、読むものの名前
 */
function parseJson(
  content: string,
  name: string,
): unknown
{
  try {
    return JSON.parse(content);
  } catch {
    fail(`${name} を JSON として読めません: ${content.slice(0, 500)}`);
  }
}

/**
 * 値が（配列でない）オブジェクトかを返す。
 *
 * @param value 確かめる値
 */
function isObject(
  value: unknown,
): value is Record<string, unknown>
{
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * エラーのメッセージを出して、終了コード 1 で終わる。
 *
 * @param message 出すエラーのメッセージ
 */
function fail(
  message: string,
): never
{
  console.error(`エラー: ${message}`);
  process.exit(1);
}
