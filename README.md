# Карман

«Карман» — приложение для управления личными финансами, планирования расходов и накоплений. Помогает пользователю понимать, сколько денег можно потратить сейчас без ущерба для будущих планов и финансовых целей.

Индивидуальный учебный проект по дисциплине «Техническая грамотность», Университет ИТМО.

## Версии и сдача

[Материалы курса и ссылки](docs/submission.md) · [Версия КТ‑4](https://github.com/mariaveshikova-debug/karman/commit/36c6dfd8b5b981f73fa949d4caddebef0810e034) · [Публичный домен](https://karman-beta.vercel.app) · [Результаты проверок](docs/verification.md)

По умолчанию открывается деморежим КТ‑2 с тремя экранами и историей в текущем браузере. В режиме Supabase доступны вход, роли и работа с расходами. В итоговой конфигурации можно завести счета и карманы, составить планы, проверить покупку и получить пояснение Gemma.

## Состояния КТ-2

| Экран | Состояние | Адрес |
| --- | --- | --- |
| Мой карман | Обычный обзор | `/` |
| Мой карман | Loading | `/?state=loading` |
| Мой карман | Empty | `/?state=empty` |
| Мой карман | Error | `/?state=error` |
| Мой карман | Success | `/?state=success` |
| Записать расход | Форма | `/expenses/new` |
| Записать расход | Предпросмотр | `/expenses/new` → «Показать изменения» |
| Записать расход | Ошибка отправки | `/expenses/new?submit=error` |
| Записать расход | Успех отправки | `/expenses/new?submit=success` |
| История операций | Записанные расходы | `/history` |
| История операций | Loading | `/history?state=loading` |
| История операций | Empty | `/history?state=empty` |
| История операций | Error | `/history?state=error` |
| История операций | Success | `/history?state=success` |

Адреса с параметрами можно открыть напрямую. Они показывают воспроизводимые состояния и ничего не записывают. Кнопка «Настроить бюджет» остаётся неактивной до реализации согласованного сценария.

В [docs/screens](docs/screens/) сохранены 23 PNG. На 375 px сняты все состояния трёх экранов. На 768 и 1440 px — все состояния главной и успешные состояния формы и истории.

## КТ‑3 · Режим Supabase

В режиме `KARMAN_DATA_MODE=supabase` защищённые экраны используют Supabase Auth и серверные запросы к базе. В истории доступны изменение и подтверждаемое удаление собственных расходов. Администратор работает с общим справочником категорий. По умолчанию сохраняется режим КТ‑2.

КТ‑3 проверена из локального приложения с облачным Supabase. Для повтора нужен отдельный тестовый проект: скрипт создаёт и удаляет синтетические учётные записи. Для прогона браузерных тестов КТ‑2 в рабочей папке с настроенным Supabase задайте `KARMAN_DATA_MODE=demo` перед запуском. [Запуск и проверка Supabase](supabase/README.md) · [Схема](docs/schema.md) · [Политики и аудит](docs/security.md) · [Фактические результаты](docs/verification.md) · [Сценарий записи](docs/specs/kt3-video.md)

## КТ-4 · Приёмка и выпуск

Ключевой сценарий покрыт браузерными проверками. Исправление отрицательного остатка прошло через отдельные красный и зелёный коммиты и облачную приёмку. [Критерии приёмки](docs/acceptance.md) · [Журнал бага](docs/bugs.md) · [Деплой, откат и мониторинг](docs/deployment.md)

## Итоговое задание

Счета, карманы, планирование и прогноз покупки описаны в [спецификации бюджета](docs/specs/budget-planning.md). Там же приведены порядок включения миграций и команда локальной сквозной проверки.

[Накопления, планирование и риск покупки](docs/specs/budget-workflows.md) описывает вклады с нескольких счетов, графики, месячные лимиты и правила прогноза.

[Инструкция «Совета Кармана»](docs/specs/karman-advice-ollama.md) описывает локальную Ollama, шлюз ngrok, демонстрационные URL и подключение к Preview. [Отчёт оценки](docs/llm-evals.md) содержит десять критериев, фактические ответы и сверку с требованиями защиты.

[Подготовка к защите](docs/specs/defense-release.md) описывает демонстрационные бюджеты, проверку изоляции и последовательность итоговой выкладки.

## Технологии

- Next.js — фреймворк приложения.
- TypeScript — язык разработки.
- Tailwind CSS — стилизация интерфейса.
- shadcn/ui и Radix UI — UI-компоненты.
- Vitest — модульное тестирование.
- Playwright — E2E-тестирование.
- GitHub Actions — автоматические проверки.

## Локальный запуск

Необходимые инструменты: Node.js 24 LTS и Git.

```bash
git clone https://github.com/mariaveshikova-debug/karman.git
cd karman
npm ci
npm run dev
```

Открыть приложение: http://localhost:3000.

При ограничении выполнения сценариев в PowerShell использовать `npm.cmd` вместо `npm`.

Без дополнительной настройки работает деморежим. Для воспроизведения конкретной версии после клонирования выполните `git switch --detach <SHA>` перед `npm ci`. Разворачивайте итоговую версию из коммита, содержащего девять миграций.

## Запуск со своей базой Supabase

1. Создайте пустой тестовый проект Supabase. Дождитесь готовности и запишите его Project Ref. Используйте Node.js 24 и установленный через `npm ci` Supabase CLI. В отдельной папке проекта выполните `npx supabase login`.
2. Выполните `npx supabase migration list --remote=<project-ref>`, затем `npx supabase db push --remote=<project-ref> --dry-run --skip-vault`. Замените обозначение в угловых скобках идентификатором нового проекта. Для чистой базы ожидаются три миграции КТ‑3 и шесть миграций планирования вплоть до `20261216000600`. После сверки цели и разрешения владельца запустите `npx supabase db push --remote=<project-ref> --skip-vault`. Повторный dry-run должен быть пустым. [Подробности](docs/specs/budget-rollout.md).
3. В Authentication → Users создайте с подтверждённой почтой двух тестовых пользователей и отдельного администратора. Пароли храните вне репозитория. Доверенный оператор сверяет UUID третьего пользователя и выполняет в SQL Editor только для него приведённую ниже команду. Обычным пользователям записи роли не нужны.

   ```sql
   insert into private.user_roles (user_id, role) values ('<UUID администратора>'::uuid, 'admin');
   ```

4. Создайте локальный `.env.local` в корне. Для `SUPABASE_URL` возьмите Project URL, для `SUPABASE_PUBLISHABLE_KEY` — publishable key этого проекта. Для `KARMAN_DATA_MODE` выберите режим Supabase (`supabase`), для `KARMAN_BUDGET_V2` включите планирование (`true`). Не используйте ключ с привилегиями оператора. Перезапустите `npm run dev`, откройте [вход](http://localhost:3000/login).
5. У первого пользователя создайте рублёвый счёт на 2 500 ₽. Сохраните расход «Кофе» на 100 ₽ и обновите историю. Ожидается одна запись и 2 400 ₽ свободных средств. Под второй сессией проверьте отсутствие этого расхода. Под администратором откройте справочник категорий. [Проверка прав](docs/security.md).
6. Для совета настройте [Ollama и защищённый шлюз](docs/specs/karman-advice-ollama.md) той же версии, что и приложение. Включите `KARMAN_ADVICE_ENABLED`, задайте серверный адрес маршрута, токен, модель и таймаут. Для демонстрации [трёх состояний](docs/llm-evals.md) отдельно включите `KARMAN_ADVICE_DEMO`. После изменения настроек перезапустите процесс.

## Имена переменных окружения

| Где читаются | Имена без значений |
| --- | --- |
| Приложение · Supabase и бюджет | `KARMAN_DATA_MODE`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `KARMAN_BUDGET_V2` |
| Приложение · серверный вызов Gemma и демонстрация | `KARMAN_ADVICE_ENABLED`, `KARMAN_ADVICE_DEMO`, `KARMAN_OLLAMA_MODEL`, `KARMAN_OLLAMA_TIMEOUT_MS`, `KARMAN_OLLAMA_TOKEN`, `KARMAN_OLLAMA_URL` |
| Проверка деплоя | `KARMAN_PRODUCTION_URL` |
| Playwright и снимки КТ‑2 | `CI`, `CAPTURE_KT2_SCREENS` |
| Тестовые скрипты Supabase и PostgreSQL | `KARMAN_TEST_APP_URL`, `KARMAN_TEST_KT4`, `KARMAN_TEST_PASSWORD`, `KARMAN_TEST_PGPORT`, `KARMAN_TEST_PSQL`, `SUPABASE_LOCAL_SECRET_KEY` |
| Подготовка синтетических данных | `KARMAN_DEFENSE_BASE_DATE`, `KARMAN_DEFENSE_DEMO2_PASSWORD`, `KARMAN_DEFENSE_DEMO_PASSWORD`, `KARMAN_DEFENSE_PUBLISHABLE_KEY`, `KARMAN_DEFENSE_SUPABASE_URL` |

Шлюз также читает `KARMAN_OLLAMA_MODEL` и `KARMAN_OLLAMA_TOKEN`. В Vercel для работы приложения нужны только настройки первых двух строк. Остальные имена относятся к инструментам. Полный [список для МЗ‑4](docs/mz-4.txt) включает каждое имя один раз.

## Проверки

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Для тестов КТ‑2 выберите режим `demo` в `KARMAN_DATA_MODE` и освободите порт 3100. Для проверки планирования в отдельной PGlite выполните `npm run test:budget:browser` после сборки. При обычном прогоне тесты проверяют компоновку без записи PNG. Для обновления снимков КТ-2 в PowerShell выполни:

```powershell
$env:CAPTURE_KT2_SCREENS = '1'
npm.cmd run test:e2e -- tests/e2e/kt2-screens.spec.ts
Remove-Item Env:CAPTURE_KT2_SCREENS
```

CI выполняет автоматические проверки при push и pull request.

Результаты итогового прогона на Node.js 24.22.3 см. в спецификации КТ-2. [Приёмка фронтенда](docs/specs/kt2-frontend.md)

## Структура проекта

- `app/` — страницы приложения и серверные маршруты.
- `app/globals.css` — дизайн-токены Tailwind CSS.
- `components/` — компоненты интерфейса.
- `tests/unit/` — модульные тесты.
- `tests/e2e/` — E2E-тесты.
- `docs/` — спецификации и планы реализации.
- `supabase/migrations/` — миграции базы данных.
- `.github/workflows/` — конфигурация CI.

## Документация

- [PRODUCT.md](PRODUCT.md) — концепция и границы продукта.
- [AGENTS.md](AGENTS.md) — правила работы ИИ-агента.
- [DESIGN.md](DESIGN.md) — правила оформления интерфейса.
- [DECISIONS.md](DECISIONS.md) — журнал технических решений.
- Спецификации КТ-2. [Мой карман](docs/specs/kt2-my-pocket.md) · [Записать расход](docs/specs/kt2-expense-form.md) · [История операций](docs/specs/kt2-history.md)
- [Спецификация «Мой карман» для КТ-1](docs/specs/my-pocket.md)
- [UI Карман в Figma](https://www.figma.com/design/tp7dM185osN4FrHu3d6mM4/?node-id=40002063-131) · [Правила сценариев](docs/specs/ui-karman-scenarios.md)
- [Исходные макеты проекта](https://www.figma.com/design/jWMYmnjczf0J8U2VT4mj6q/)
- [Карта пяти пар](docs/course-map.md)
- [Проверка исходной заготовки](docs/verification.md)

## Безопасность

Реальные финансовые данные, пароли, API-ключи и файлы `.env` не должны попадать в репозиторий. Список читаемых имён приведён выше.

Приложение не осуществляет реальные платежи и банковские переводы.
