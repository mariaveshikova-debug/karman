# КТ-4 · Vercel, откат и мониторинг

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

- После публикации workflow в `main` вручную запустить **production health**, проверить успешный запуск и сохранить ссылку на его журнал. По умолчанию проверяется `https://karman-beta.vercel.app`. Если постоянный адрес изменится, задать новый HTTPS-адрес в переменной репозитория `KARMAN_PRODUCTION_URL` через **Settings → Secrets and variables → Actions → Variables**. Расписание запускает проверку каждый час в 17 минут по UTC.
- Каждый запрос ограничен 10 секундами. Журнал успешной проверки содержит маршрут, HTTP-статус и время ответа. Тайм-аут, неверный ответ или неожиданный редирект проваливают workflow. При отказе открыть Runtime Logs для нужного Deployment ID и проверить Supabase Dashboard для ошибок Auth, PostgREST и PostgreSQL. [Vercel Logs](https://vercel.com/docs/logs/runtime)
- В отчёт выпуска включить URL Preview и Production, SHA и Deployment ID, ссылки на зелёные прогоны, время и HTTP-результаты до отката, после него и после возврата, ссылку на мониторинг. Облачные результаты фиксируются после фактической проверки.
