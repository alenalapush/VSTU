# Репозиторий и E2E-проверки

**Репозиторий:** https://github.com/alenalapush/VSTU
**Локальная папка:** `D:\Workspace\VSTU`
**Стек:** Node.js, TypeScript, `browse` CLI

## Быстрый старт

```powershell
cd D:\Workspace\VSTU
npm install
npm run test:e2e      # E2E-проверка портала
npm run typecheck     # проверка типов
```

## Что где лежит

| Путь | Назначение |
|------|------------|
| `sdd/` | ТЗ, отчёты, результаты проверок |
| `e2e/bitrix24.e2e.mts` | E2E-сценарий (отделы, задачи, чек-листы, связи) |
| `e2e/run.mts` | Node-обёртка запуска сценария |
| `e2e/README.md` | Подробная инструкция по E2E |
| `docs/` | Памятки (эта папка) |
| `package.json` | Скрипты `test:e2e` и `typecheck` |

## Как работает E2E

REST API и вебхуки на портале недоступны из-за тарифа. Поэтому проверка идёт
через **реальный Chrome** с уже открытой сессией администратора — с помощью
расширения и CLI `browse`.

Требования:

1. Node.js >= 22.13.
2. `npm install` выполнен.
3. `browse` CLI установлен.
4. Расширение browse подключено к Chrome, браузер запущен.
5. В этом Chrome выполнен вход на портал под администратором.

Сценарий только читает данные, ничего не меняет. В конце печатает
`Итого: 53 passed, 0 failed`.

## Полезные команды

| Команда | Что делает |
|---------|------------|
| `npm run test:e2e` | Запускает E2E-проверку |
| `node e2e/run.mts` | То же напрямую |
| `npm run typecheck` | Проверяет типы TypeScript |
| `git status` | Что изменено |
| `git log --oneline -5` | Последние коммиты |

Другой путь к CLI:

```powershell
$env:BROWSE_BIN="C:\path\to\browse.exe"; node e2e/run.mts
```

## Результаты

- `sdd/e2e-results.md` — подробный отчёт последнего прогона.
- `sdd/bitrix24-implementation-report.md` — что и как реализовано на портале.

## Важно

- Не коммитить пароли и cookie.
- Временные файлы E2E лежат в `e2e/.generated/` и в git не попадают.
- Если задачи пересозданы и получили новые ID — обновить `EXPECTED`
  в `e2e/bitrix24.e2e.mts`.
