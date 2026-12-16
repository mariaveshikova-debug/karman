# КТ-4 · Vercel, откат и мониторинг

## Учебный откат 16 декабря 2026 года

Студент проверил восстановление предыдущей сборки без изменения кода и базы. Для этого в Vercel использовал повторное развёртывание того же [коммита main](https://github.com/mariaveshikova-debug/karman/commit/e23e8af3447e76667bf3dbbf376e3694dd6472ad). Обе сборки имели статус Ready. Сбой приложения в диагностическом Preview относится к отдельной проверке мониторинга.

1. В [списке деплоев](kt4-rollback.png) строка `Redeploy of Gm4uRvP5Y` отмечена красным значком Production. После Instant Rollback синяя отметка возврата стоит у `e23e8af` из `main`. Префикс исходного деплоя совпадает с [карточкой Vercel из GitHub](https://vercel.com/mariaveshikova-debug/karman/Gm4uRvP5YoEds6oQ6fq5DkATYtcC). Это переключение между сборками одного SHA.
2. В [настройках Production](kt4-autodeploy.png) видны ветка `main`, включённое автоматическое назначение доменов и `karman-beta.vercel.app`. Снимок подтверждает состояние настройки. Последовательность нажатий в панели, включая Undo Rollback, по нему установить нельзя.
3. После получения снимков агент запустил `node scripts/check-deployment.mjs` на [публичном домене](https://karman-beta.vercel.app). Результаты для гостя приведены в [отчёте](verification.md). При следующем автоматическом выпуске из main нужно сверить новый SHA, статус Vercel и доступность домена.

## Выпуск

Базовый релиз — [`e23e8af` в main](https://github.com/mariaveshikova-debug/karman/commit/e23e8af3447e76667bf3dbbf376e3694dd6472ad). [GitHub Actions](https://github.com/mariaveshikova-debug/karman/actions/runs/49169524342) завершился успешно. Регрессионный PR и свидетельства проверки перечислены в [критериях приёмки](acceptance.md).

Production доступен по адресу [karman-beta.vercel.app](https://karman-beta.vercel.app). Проект уже связан с GitHub: у базового коммита есть [статус Vercel](https://vercel.com/mariaveshikova-debug/karman/Gm4uRvP5YoEds6oQ6fq5DkATYtcC). Проверку конфигурации импорта ниже используй для нового окружения или восстановления настройки.

1. В Vercel импортировать GitHub-репозиторий `mariaveshikova-debug/karman`. Выбрать Next.js, корень репозитория и Node.js 24.x. Production Branch — `main`, команда сборки — `npm run build`.
2. Задать в нужном окружении следующие переменные. Значения хранятся в Vercel. [Настройка переменных Vercel](https://vercel.com/docs/environment-variables)

   | Переменная | Значение |
   | --- | --- |
   | `KARMAN_DATA_MODE` | `supabase` |
   | `SUPABASE_URL` | Project URL согласованного проекта Supabase |
   | `SUPABASE_PUBLISHABLE_KEY` | Publishable key согласованного проекта |

3. Проверить Preview до подключения постоянного адреса. Сверить SHA, состояние Ready и результат smoke-проверки. При включённой Deployment Protection проверить Preview через авторизованный браузер Vercel. После установки переменных создать новый деплой с нужным окружением.
4. Опубликовать на Production тот же проверенный коммит. На постоянном адресе повторить smoke, затем проверить вход и чтение своей истории под синтетической записью. Если первый импорт уже создал Production, выполнить эти проверки до передачи ссылки для сдачи.

```powershell
$env:KARMAN_PRODUCTION_URL = 'https://адрес-деплоя'
node scripts/check-deployment.mjs
```

Автоматический smoke делает три GET-запроса без учётных данных. Проверяются JSON от `/api/health`, HTML от `/login` и редирект с `/history` на `/login` того же приложения. Связь с Supabase и права читающего пользователя подтверждаются отдельно входом и чтением истории.

## Откат приложения

1. При недоступности Production или подтверждённой регрессии открыть **Logs** в Vercel, отфильтровать Production и HTTP 5xx. Зафиксировать время, маршрут, статус и Deployment ID. [Документация Runtime Logs](https://vercel.com/docs/logs/runtime)
2. Найти предыдущий рабочий Production-деплой с совместимой схемой и конфигурацией. Сопоставить Deployment ID и коммит. Для учебной репетиции использовать два здоровых деплоя с совместимой схемой. Если доступен только один, сначала создать второй проверенный Production-деплой.
3. В **Production Deployment → Instant Rollback** выбрать предыдущий деплой и проверить домены перед подтверждением. На Hobby доступен предыдущий Production-деплой. Деплой включает сохранённую на момент сборки конфигурацию. Откат переключает трафик приложения, состояние Supabase проверяется отдельно. [Instant Rollback](https://vercel.com/docs/instant-rollback)
4. На постоянном адресе повторить smoke и проверить вход с чтением истории. Зафиксировать активный Deployment ID и результат. В учебной репетиции выбрать **Undo Rollback**, вернуть целевой проверенный деплой, повторить smoke и сверить ID. [Возврат с отката](https://vercel.com/docs/instant-rollback#undo-a-rollback)

## Мониторинг

- После публикации workflow в `main` вручную запустить **production health**, проверить успешный запуск и сохранить ссылку на его журнал. По умолчанию проверяется `https://karman-beta.vercel.app`. Если постоянный адрес изменится, задать новый HTTPS-адрес в переменной репозитория `KARMAN_PRODUCTION_URL` через **Settings → Secrets and variables → Actions → Variables**. Расписание `17 */6 * * *` запускает проверку в 00:17, 06:17, 12:17 и 18:17 UTC.
- Каждый запрос ограничен 10 секундами. Успешная проверка выводит маршрут, HTTP-статус и время ответа. При отказе журнал указывает маршрут и причину, а для неожиданного статуса — ожидаемое и полученное значения. Из журналов исключены тела ответов, значения `Location`, полный URL и исходные сетевые исключения. Для расследования ошибки приложения открыть Runtime Logs по Deployment ID. Ошибки Auth, PostgREST и PostgreSQL проверяются в Supabase Dashboard. [Vercel Logs](https://vercel.com/docs/logs/runtime)
- В отчёт выпуска включить URL Preview и Production, SHA и Deployment ID, ссылки на зелёные прогоны, время и HTTP-результаты до отката, после него и после возврата, ссылку на мониторинг. Облачные результаты фиксируются после фактической проверки.

## Репетиция КТ-4 с открытым PR №2

Рабочий [PR №2](https://github.com/mariaveshikova-debug/karman/pull/2) остаётся открытым для ревью. Текущая исходная точка в Git — `main` на `e23e8af`. Все переключения ниже выполняются в [проекте Vercel «Карман»](https://vercel.com/mariaveshikova-debug/karman) под аккаунтом владельца. SHA и Deployment ID активного Production сверяются в панели перед переключением.

### Production: откат и возврат

1. В Vercel открой **Overview → Production Deployment**. Запиши исходный Deployment ID или неизменяемый URL, SHA, постоянный домен `karman-beta.vercel.app` и время. В **Deployments → Production** найди предыдущий деплой **Ready**, который обслуживал Production и совместим с текущей схемой и режимом Supabase. Открой его неизменяемый адрес в браузере с доступом к Vercel и проверь `/api/health`, `/login` и чтение своей истории под синтетической записью. Если подходящего второго деплоя нет, выполни **Redeploy → Production** для текущего проверенного коммита, дождись **Ready**, повтори проверки и зафиксируй оба разных Deployment ID. Один SHA у двух готовых деплоев допустим для репетиции маршрутизации. [Управление деплоями](https://vercel.com/docs/deployments/managing-deployments)
2. Запусти smoke на постоянном адресе и сохрани результат **до отката**. В **Overview → Production Deployment → Instant Rollback** выбери совместимый предыдущий деплой, сверив его ID и домен. Подтверди откат. Сохрани кадр с отметкой отката и новым активным Deployment ID. Данные и конфигурацию Supabase оставь как есть. [Instant Rollback](https://vercel.com/docs/instant-rollback)
3. Снова запусти smoke на том же домене. Проверь вход и чтение истории с синтетической записью. Если проверка не проходит, сразу переходи к возврату. Сохрани время и ответы HTTP **после отката**.
4. В **Overview → Production Deployment → Manage** выбери исходный рабочий деплой и нажми **Confirm**. Это возврат с отката. Сохрани активный ID и экран, на котором больше нет отметки об откате. Повтори smoke и вход с чтением истории. Продвижение исходного деплоя восстанавливает автоматическое назначение Production-домена последующим релизам. Для сдачи дополнительно зафиксируй следующий согласованный автоматический Git-деплой из `main`: SHA, ссылку на запуск, Deployment ID и появление постоянного домена. Ручной Redeploy фиксируется как ручной. [Возврат с отката](https://vercel.com/docs/instant-rollback#undo-a-rollback)

Во всех трёх точках используется одна команда:

```powershell
$env:KARMAN_PRODUCTION_URL = 'https://karman-beta.vercel.app'
node scripts/check-deployment.mjs
```

### Runtime Logs: реальная ошибка приложения

1. Используй отдельную [ветку `ops/kt4-monitoring-rehearsal`](https://github.com/mariaveshikova-debug/karman/tree/ops/kt4-monitoring-rehearsal). Она содержит базовый код `e23e8af`. В проекте Vercel открой **Settings → Environment Variables**. Создай два переопределения со средой **Preview** и с выбранной **только** веткой `ops/kt4-monitoring-rehearsal`: `KARMAN_DATA_MODE=supabase` и `SUPABASE_PUBLISHABLE_KEY=kt4-invalid-key`. Вторая строка — заведомо неверное тестовое значение. Общие переменные и Production оставь как есть. [Переменные конкретной Preview-ветки](https://vercel.com/docs/environment-variables#preview-environment-variables)
2. Открой **Deployments → Create Deployment**, укажи имя ветки `ops/kt4-monitoring-rehearsal` и дождись готовности нового Preview. Если ветка уже имеет деплой, можно сделать **Redeploy** именно для её Preview. Сверь ID, ветку и окружение в карточке. Используй неизменяемый URL этого Preview. [Деплой из Git reference](https://vercel.com/docs/git#creating-a-deployment-from-a-git-reference)
3. Во вкладке с авторизацией Vercel открой DevTools → **Network**, затем один раз открой `/login` диагностического Preview. Зафиксируй HTTP 500 на запросе документа. Если видишь редирект на Vercel, сначала заверши вход в Vercel и повтори запрос. Пароль от «Кармана» для воспроизведения не нужен.
4. Сразу открой **Logs**, выбери окружение **Preview**, нужный Deployment ID или ветку, путь `/login` и статус **500**. Открой запись запроса и сохрани время UTC, Request ID, Deployment ID, уровень и сообщение приложения `Supabase requires a URL and a publishable or legacy anon key.` В локальном прогоне это исключение возникло в коде приложения до обращения к Supabase. Для сдачи нужен фактический HTTP 500 и запись Runtime Logs этого Preview. Кадр с сообщением и идентификаторами сохрани сразу, пока запись находится в журнале. [Фильтры и время хранения Runtime Logs](https://vercel.com/docs/logs/runtime)
5. Удали два переопределения только у диагностической ветки. Выпусти новый Preview этой ветки с корректной Preview-конфигурацией и проверь, что `/login` снова возвращает 200. Если общей корректной Preview-конфигурации ещё нет, укажи её для диагностической ветки через Vercel и выпусти новый Preview. Повтори smoke Production и проверь, что [Preview ревью PR №2](https://karman-git-fix-kt4-mobile-navigatio-4bfb10-mariaveshikova-debug.vercel.app) остаётся на своей ветке.

### Подтверждения для сдачи

| Этап | Что приложить | Состояние |
| --- | --- | --- |
| Исходная проверка | URL, SHA в Git, зелёный CI и результат публичного smoke. Исходный Deployment ID взять из панели Vercel перед репетицией. | Git, CI и HTTP-проверка подтверждены |
| Откат Production | [Список деплоев Vercel](kt4-rollback.png) | Повторный деплой отключён, у исходной версии из main видна отметка отката. |
| Возврат и автоматическая публикация | [Настройки Production](kt4-autodeploy.png) | Для ветки main включено автоматическое назначение домена. Следующий релиз проверяется по SHA и доступности приложения. |
| Ошибка приложения | Запись Preview Runtime Logs с `GET /login → 500`, сообщением, стеком и источником запроса. | [Подтверждена в Vercel Runtime Logs](kt4-monitoring-error.webp.png) |
| Восстановление диагностического Preview | Открытие страницы `/login` после пересборки Preview. | Студент подтвердил удаление временных переменных, пересборку и корректное открытие страницы. HTTP-статус отдельно не проверялся. [Результаты проверки](verification.md#15-декабря-2026--ошибка-приложения-в-vercel-runtime-logs) |

На скриншотах оставляй только сведения, нужные для проверки. Копии заголовков целиком, значения переменных, cookie и учётные данные в отчёт не включай.

### Подготовка к репетиции 16 декабря 2026

Публичный домен `karman-beta.vercel.app` прошёл smoke: `/api/health` — HTTP 200 за 1 212 мс, `/login` — HTTP 200 за 1 955 мс, `/history` — HTTP 307 за 423 мс. GitHub подтвердил `main` на `e23e8af` и открытый PR №2 на `34a064f`. Активный и предыдущий совместимый Deployment ID предстоит взять из панели Vercel. Публичный smoke и SHA в Git не подтверждают фактическое переключение домена.

Владелец проекта выполняет шаги **Instant Rollback → Manage → Confirm** и сохраняет три кадра с Deployment ID и временем: до отката, после него и после возврата. После согласованного автоматического релиза сохранить четвёртое подтверждение с новым SHA и привязкой домена. До этого облачная активация «Совета Кармана» остаётся на этапе подготовки. [Порядок настройки Preview «Совета Кармана»](specs/karman-advice-ollama.md#preview-на-vercel)

Владелец сообщил, что второй Production-деплой создан и открывается. Откат и возврат он выполняет вручную. Deployment ID, подтверждения переключений и следующего автодеплоя пока не приложены. [Подготовка итогового выпуска](specs/defense-release.md)

## Сверка 16 декабря 2026 года перед сдачей

| Проверка | Подтверждение |
| --- | --- |
| [Постоянный адрес](https://karman-beta.vercel.app) | `node scripts/check-deployment.mjs` подтвердил `/api/health` 200 с проверкой JSON, `/login` 200 с HTML, `/history` 307 на вход. Время 1 146, 1 609 и 308 мс соответственно. |
| GitHub и Vercel | Для `e23e8af` зафиксирован [успешный статус Vercel](https://vercel.com/mariaveshikova-debug/karman/4H9txYiJkwqoAQ6viG5WYqHGfq8g). У открытого [PR №2](https://github.com/mariaveshikova-debug/karman/pull/2) на `34a064f` зелёные [Actions](https://github.com/mariaveshikova-debug/karman/actions/runs/49644375886) и [Preview](https://vercel.com/mariaveshikova-debug/karman/8zFw2oR9iwzLTftfuqCaAqgyJbBh). |
| Мониторинг | [Снимок события](kt4-monitoring-error.webp.png) и [отчёт](verification.md) фиксируют ошибку конфигурации Supabase при входе и восстановление диагностического Preview. |
| Откат Production | GitHub Deployments вернул пустой список. Статус Vercel у коммита не показывает историю переключений домена. На момент проверки в репозитории отсутствует снимок списка деплоев, по которому можно подтвердить Instant Rollback и возврат автодеплоя. |

Для завершения проверить в Vercel **Deployments → Production** с историей переключений и привязкой постоянного домена. Сохранить в `docs/` снимок списка с предыдущим и восстановленным деплоем. При необходимости приложить событие Undo Rollback и следующий автоматический деплой из main. В журнал внести отдельной записью фактические дату, причину или учебную цель, версии и результат проверки после переключения. До подтверждения не приписывать ошибку из Preview рабочей версии.
