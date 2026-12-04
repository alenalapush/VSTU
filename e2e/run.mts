#!/usr/bin/env node
/**
 * Запуск E2E-сценария Bitrix24 через CLI browse.
 *
 * Сценарий лежит в e2e/bitrix24.e2e.mts (TypeScript). Перед запуском типы
 * снимаются встроенным в Node стриппером (node:module → stripTypeScriptTypes),
 * потому что sandbox `browse execute` исполняет обычный JavaScript.
 *
 * Требования:
 *   - Node.js >= 22.13 (используется stripTypeScriptTypes);
 *   - установлен и запущен `browse` CLI;
 *   - расширение browse подключено к Chrome;
 *   - в этом Chrome выполнен вход на портал под администратором.
 *
 * Запуск: `npm run test:e2e` (или `node e2e/run.mts`).
 * Другой путь к browse: переменная окружения BROWSE_BIN.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

type E2eResult = { group: string; name: string; ok: boolean; detail: string };

type E2ePayload = {
  results?: E2eResult[];
  fatal?: string;
  summary?: { portal: string; checkedAt: string };
};

const here = path.dirname(fileURLToPath(import.meta.url));
const spec = path.join(here, 'bitrix24.e2e.mts');
const generatedDir = path.join(here, '.generated');
const generated = path.join(generatedDir, 'bitrix24.e2e.mjs');

function resolveBrowse(): string | null {
  const candidates = [
    process.env.BROWSE_BIN,
    path.join(homedir(), '.local', 'bin', process.platform === 'win32' ? 'browse.exe' : 'browse'),
    'browse',
  ].filter((value): value is string => !!value);

  return candidates.find((candidate) => candidate === 'browse' || existsSync(candidate)) ?? null;
}

function runCli(): number {
  const source = readFileSync(spec, 'utf8');
  const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
  mkdirSync(generatedDir, { recursive: true });
  writeFileSync(generated, `${stripped}\nreturn await run();\n`, 'utf8');

  const bin = resolveBrowse();
  if (!bin) {
    console.error('Не найден CLI browse. Установите его или задайте BROWSE_BIN.');
    return 2;
  }

  console.log(`browse: ${bin}`);
  console.log(`spec:   ${spec}\n`);

  const run = spawnSync(
    bin,
    ['execute', '--file', generated, '--timeoutMs=300000'],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );

  if (run.error) {
    console.error('Не удалось запустить browse:', run.error.message);
    return 2;
  }

  const stdout = run.stdout ?? '';
  const stderr = run.stderr ?? '';
  if (stderr.trim()) console.error(stderr.trim());

  // CLI печатает "tab: <id>" и затем JSON-результат (возможно, в несколько строк).
  const tabLine = stdout.match(/^tab:\s*(\S+)/m);
  const start = stdout.indexOf('{', tabLine ? stdout.indexOf(tabLine[0]) : 0);
  const end = stdout.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    console.error('Не удалось разобрать ответ browse. Полный вывод:\n');
    console.error(stdout.slice(0, 4000));
    return 2;
  }

  const payloadText = stdout.slice(start, end + 1);
  let payload: E2ePayload;
  try {
    payload = JSON.parse(payloadText) as E2ePayload;
  } catch (error) {
    console.error('Ответ browse не является корректным JSON:', (error as Error).message);
    console.error(payloadText.slice(0, 4000));
    return 2;
  }

  if (payload.fatal) {
    console.error(`FATAL: ${payload.fatal}`);
    return 2;
  }

  const results = payload.results ?? [];
  const groups = new Map<string, E2eResult[]>();
  for (const result of results) {
    const list = groups.get(result.group) ?? [];
    list.push(result);
    groups.set(result.group, list);
  }

  for (const [group, items] of groups) {
    console.log(`\n# ${group}`);
    for (const result of items) {
      const mark = result.ok ? 'PASS' : 'FAIL';
      const detail = result.detail ? `  [${result.detail}]` : '';
      console.log(`  ${mark}  ${result.name}${detail}`);
    }
  }

  const passed = results.filter((result) => result.ok).length;
  const failed = results.length - passed;

  console.log('\n' + '-'.repeat(60));
  console.log(`Итого: ${passed} passed, ${failed} failed, всего ${results.length}`);
  if (payload.summary) {
    console.log(`Портал: ${payload.summary.portal}  Проверено: ${payload.summary.checkedAt}`);
  }
  if (tabLine) {
    console.log(`Вкладка: ${tabLine[1]} (закроется автоматически или: browse tabs close --tab ${tabLine[1]})`);
  }

  return failed > 0 ? 1 : 0;
}

let exitCode = 2;
try {
  exitCode = runCli();
} finally {
  rmSync(generatedDir, { recursive: true, force: true });
}
process.exit(exitCode);
