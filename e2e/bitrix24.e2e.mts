/**
 * E2E-проверка реализации sdd/bitrix24-departments-and-tasks.md на портале Bitrix24.
 *
 * Файл написан на TypeScript и выполняется не Node-ом напрямую, а в sandbox
 * `browse execute` (см. e2e/run.mts, который снимает типы и оборачивает код):
 *   browse execute --file <сгенерированный .mjs> --timeoutMs=300000
 *
 * Почему так: на портале действует тариф без REST API/вебхуков, поэтому
 * проверка идёт через реальный браузер с активной сессией администратора.
 * Данные задач читаются внутренним JSON-эндпоинтом карточки задачи
 * (tasks.v2.*), который использует сам интерфейс Битрикс24.
 */

// --- Типы sandbox-окружения browse -----------------------------------------

interface SandboxPage {
  goto(url: string, options?: { waitUntil?: 'load' | 'domcontentloaded' | 'networkidle'; timeout?: number }): Promise<unknown>;
  url(): string;
  evaluate<R>(fn: () => R | Promise<R>): Promise<Awaited<R>>;
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<Awaited<R>>;
  waitForTimeout(ms: number): Promise<void>;
  close(): Promise<void>;
}

declare const page: SandboxPage;

// --- Типы сценария ---------------------------------------------------------

type CheckResult = {
  group: string;
  name: string;
  ok: boolean;
  detail: string;
};

type Summary = {
  portal: string;
  checkedAt: string;
  total: number;
  passed: number;
  failed: number;
};

type RunResult = {
  results: CheckResult[];
  summary?: Summary;
  fatal?: string;
};

type EmployeeRef = { id: number; name: string };

type ExpectedTask = {
  title: string;
  responsible: EmployeeRef;
  auditors: EmployeeRef[];
  deadlineTs: number;
  tags: string[];
  checklist: string[];
  related: number[];
};

type TaskActual = {
  apiStatus: string | null;
  apiError: string | null;
  title: string | null;
  description: string;
  responsible: EmployeeRef | null;
  auditors: EmployeeRef[];
  deadlineTs: number | null;
  tags: string[];
  checklist: string[];
  checklistRawCount: number;
  related: number[];
  relatedStatus: string | null;
};

type ExpectedDepartment = {
  id: number;
  name: string;
  head: string;
  headEmail: string;
  parent: string;
};

// --- Ожидаемые данные (см. sdd/bitrix24-implementation-report.md) -----------

const PORTAL = 'https://b24-ci4pt1.bitrix24.by';

const EXPECTED: {
  tasks: Record<number, ExpectedTask>;
  departments: ExpectedDepartment[];
} = {
  tasks: {
    4: {
      title: 'T1. Разработка программы',
      responsible: { id: 12, name: 'Алексей Шапко' },
      auditors: [{ id: 1, name: 'alenalapush@gmail.com' }],
      deadlineTs: 1796400000, // 04.12.2026 19:00 Europe/Minsk
      tags: ['разработка', 'ТЗ', 'проектирование'],
      checklist: [
        'Собраны и зафиксированы требования к программе',
        'Описаны сценарии использования и границы объёма (что входит / не входит)',
        'Описана архитектура и используемые технологии',
        'Подготовлена оценка сроков и трудозатрат',
        'ТЗ согласовано с отделом «Контроль»',
        'Создана задача T2 «Написание кода»',
      ],
      related: [6],
    },
    6: {
      title: 'T2. Написание кода',
      responsible: { id: 12, name: 'Алексей Шапко' },
      auditors: [{ id: 1, name: 'alenalapush@gmail.com' }],
      deadlineTs: 1796659200, // 07.12.2026 19:00 Europe/Minsk
      tags: ['разработка', 'код'],
      checklist: [
        'Реализация соответствует утверждённому ТЗ',
        'Код соответствует принятому стилю, проходит линтеры',
        'Добавлены/обновлены тесты',
        'Подготовлена инструкция по запуску и сборке',
        'Создан PR/MR со ссылкой в задаче',
        'Задача переведена в статус «На проверке», назначен проверяющий из «Контроля»',
      ],
      related: [4, 8],
    },
    8: {
      title: 'T3. Проверка кода',
      responsible: { id: 1, name: 'alenalapush@gmail.com' },
      auditors: [{ id: 12, name: 'Алексей Шапко' }],
      deadlineTs: 1796832000, // 09.12.2026 19:00 Europe/Minsk
      tags: ['контроль', 'ревью', 'качество'],
      checklist: [
        'Проверено соответствие кода ТЗ',
        'Проверены читаемость, структура и обработка ошибок',
        'Проверены тесты и их покрытие ключевых сценариев',
        'Проверены базовые требования безопасности (секреты, права доступа, валидация ввода)',
        'Замечания зафиксированы и классифицированы',
        'Вынесено решение: «Принято» / «На доработку»',
      ],
      related: [6],
    },
  },
  departments: [
    {
      id: 4,
      name: 'Разработчики',
      head: 'Алексей Шапко',
      headEmail: 'aleksejshapko@yandex.ru',
      parent: 'Битрикс',
    },
    {
      id: 6,
      name: 'Контроль',
      head: 'alenalapush@gmail.com',
      headEmail: 'alenalapush@gmail.com',
      parent: 'Битрикс',
    },
  ],
};

// --- Мини-фреймворк проверок ----------------------------------------------

const results: CheckResult[] = [];

function check(group: string, name: string, ok: boolean, detail?: unknown): void {
  results.push({
    group,
    name,
    ok: !!ok,
    detail: detail === undefined ? '' : String(detail),
  });
}

function sorted(list: string[]): string[] {
  return [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function sameSet(actual: string[] | null | undefined, expected: string[]): boolean {
  const a = sorted(actual ?? []);
  const b = sorted(expected);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function fmtTs(ts: number): string {
  return new Date(ts * 1000).toISOString();
}

async function waitForText(text: string, timeoutMs = 20000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const body = await page.evaluate(() => (document.body ? document.body.innerText : ''));
      if (body.includes(text)) return true;
    } catch {
      // страница ещё переходит — просто пробуем снова
    }
    await page.waitForTimeout(400);
  }
  return false;
}

async function readTasks(ids: number[]): Promise<Record<number, TaskActual>> {
  return await page.evaluate(async (taskIds: number[]) => {
    let csrf: string | null = null;

    async function action(name: string, data: Record<string, unknown>): Promise<any> {
      const doFetch = (token: string | null): Promise<Response> =>
        fetch('/bitrix/services/main/ajax.php?action=' + name, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'X-Bitrix-Csrf-Token': token } : {}),
          },
          body: JSON.stringify(data),
          credentials: 'include',
        });

      let response = await doFetch(csrf);
      let json = await response.json();

      // Битрикс отдаёт актуальный csrf-токен в ошибке invalid_csrf.
      if (
        json.status === 'error' &&
        json.errors?.[0]?.customData?.csrf
      ) {
        csrf = json.errors[0].customData.csrf as string;
        response = await doFetch(csrf);
        json = await response.json();
      }
      return json;
    }

    const out: Record<number, any> = {};
    for (const id of taskIds) {
      const taskResp = await action('tasks.v2.Task.get', { task: { id } });
      const checklistResp = await action('tasks.v2.CheckList.get', { taskId: id });
      const relatedResp = await action('tasks.v2.Task.Relation.Related.list', {
        taskId: id,
        withIds: true,
        withCompleted: true,
        withSubTasks: true,
        navigation: { size: 10 },
      });

      const task = taskResp.data ?? {};
      const checklist: any[] = checklistResp.data?.checklist ?? [];

      out[id] = {
        apiStatus: taskResp.status ?? null,
        apiError: taskResp.errors?.[0]?.message ?? null,
        title: task.title ?? null,
        description: task.description ?? '',
        responsible: task.responsible
          ? { id: task.responsible.id, name: task.responsible.name }
          : null,
        auditors: (task.auditors ?? []).map((user: any) => ({ id: user.id, name: user.name })),
        deadlineTs: task.deadlineTs ?? null,
        tags: (task.tags ?? []).map((tag: any) => tag.name),
        checklist: checklist
          .filter((item) => item.parentId !== 0) // «Чек-лист 1» — папка, остальные — пункты
          .sort((a, b) => a.sortIndex - b.sortIndex)
          .map((item) => item.title),
        checklistRawCount: checklist.length,
        related: relatedResp.data?.ids ?? [],
        relatedStatus: relatedResp.status ?? null,
      };
    }
    return out;
  }, ids);
}

// --- Сценарий --------------------------------------------------------------

async function run(): Promise<RunResult> {
  // 1. Доступ к порталу и активная сессия
  await page.goto(`${PORTAL}/company/personal/user/1/tasks/`, { waitUntil: 'domcontentloaded' });
  const startUrl = page.url();
  const loggedIn = /bitrix24\.by/.test(startUrl) && !/\/(auth|login)/i.test(startUrl);
  check('auth', 'Портал открывается с активной сессией администратора', loggedIn, startUrl);
  if (!loggedIn) {
    return { results, fatal: 'Нет авторизованной сессии — войдите в портал и повторите.' };
  }

  // 2. Данные задач через API карточки задачи
  const ids = Object.keys(EXPECTED.tasks).map(Number);
  const actual = await readTasks(ids);

  for (const id of ids) {
    const exp = EXPECTED.tasks[id];
    const act = actual[id];
    const prefix = `task ${id}`;

    check(prefix, 'Задача найдена и прочитана', act?.apiStatus === 'success', act?.apiError);
    check(prefix, 'Название совпадает', act?.title === exp.title, act?.title);
    check(
      prefix,
      'Ответственный совпадает',
      act?.responsible?.id === exp.responsible.id,
      act?.responsible ? `${act.responsible.id} / ${act.responsible.name}` : undefined,
    );

    const auditorsOk =
      !!act &&
      act.auditors.length === exp.auditors.length &&
      exp.auditors.every((e) => act.auditors.some((a) => a.id === e.id));
    check(
      prefix,
      'Наблюдатели совпадают',
      auditorsOk,
      act?.auditors.map((a) => `${a.id}:${a.name}`).join(', '),
    );

    check(
      prefix,
      `Срок ${fmtTs(exp.deadlineTs)}`,
      act?.deadlineTs === exp.deadlineTs,
      act?.deadlineTs != null ? `${fmtTs(act.deadlineTs)} (${act.deadlineTs})` : undefined,
    );
    check(prefix, 'Теги совпадают', sameSet(act?.tags, exp.tags), act?.tags.join(', '));

    const desc = act?.description ?? '';
    check(prefix, 'Описание содержит критерии приёмки', /Критерии приёмки/i.test(desc), `${desc.length} символов`);
    check(prefix, 'Описание содержит зависимость по цепочке', /(Зависит от T\d|Зависимость:)/i.test(desc));

    const checklistOk =
      !!act &&
      act.checklist.length === 6 &&
      exp.checklist.every((title, index) => act.checklist[index] === title);
    check(
      prefix,
      'Чек-лист: 6 пунктов в нужном порядке',
      checklistOk,
      act ? `${act.checklist.length} п.: ${act.checklist.join(' | ')}` : undefined,
    );

    check(
      prefix,
      `Связанные задачи: ${exp.related.join(', ')}`,
      sameSet(act?.related.map(String), exp.related.map(String)),
      act?.related.join(', '),
    );

    // UI: карточка задачи реально открывается и показывает описание.
    await page.goto(`${PORTAL}/company/personal/user/1/tasks/task/view/${id}/`, {
      waitUntil: 'domcontentloaded',
    });
    const uiHasTitle = await waitForText(exp.title, 20000);
    const uiBody = await page.evaluate(() => document.body.innerText);
    check(`task ${id}`, 'Карточка задачи открывается в интерфейсе', uiHasTitle);
    check(`task ${id}`, 'Карточка показывает критерии приёмки', /Критерии приёмки/.test(uiBody));
  }

  // 3. Отделы и руководители
  for (const dep of EXPECTED.departments) {
    const url =
      `${PORTAL}/company/structure.php?set_filter_structure=Y` +
      `&structure_UF_DEPARTMENT=${dep.id}&filter=Y&set_filter=Y`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const found = await waitForText('Руководитель', 20000);
    const rawBody = await page.evaluate(() => document.body.innerText);
    const body = rawBody.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
    const prefix = `department ${dep.id}`;

    check(prefix, 'Страница отдела открывается', found, page.url());
    check(prefix, `Отдел называется «${dep.name}»`, body.includes(dep.name));
    check(prefix, `Родительский отдел «${dep.parent}»`, body.includes(`${dep.parent} | ${dep.name}`));
    check(prefix, 'Блок «Руководитель» присутствует', body.includes('Руководитель'));
    check(prefix, `Руководитель — ${dep.head}`, body.includes(dep.head));
    check(prefix, `E-mail руководителя — ${dep.headEmail}`, body.includes(dep.headEmail));
  }

  // 4. Задачи видны в списке задач
  await page.goto(`${PORTAL}/company/personal/user/1/tasks/`, { waitUntil: 'domcontentloaded' });
  const listOk = await waitForText(EXPECTED.tasks[4].title, 20000);
  const listBody = await page.evaluate(() => document.body.innerText);
  check('task list', 'Список задач открывается', listOk);
  for (const id of ids) {
    check(
      'task list',
      `В списке есть «${EXPECTED.tasks[id].title}»`,
      listBody.includes(EXPECTED.tasks[id].title),
    );
  }

  await page.close();

  const passed = results.filter((r) => r.ok).length;
  return {
    results,
    summary: {
      portal: PORTAL,
      checkedAt: new Date().toISOString(),
      total: results.length,
      passed,
      failed: results.length - passed,
    },
  };
}
