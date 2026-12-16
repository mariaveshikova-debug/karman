# Ollama для «Совета Кармана»

В приложении провайдер вызывается сервером при нажатии «Получить совет». В запросе передаются только заранее определённые коды. По умолчанию используется `gemma4:12b-it-qat`. [Карточка модели Ollama](https://ollama.com/library/gemma4%3A12b-it-qat) · [Формат структурированного ответа](https://docs.ollama.com/capabilities/structured-outputs)

## Windows-компьютер с RTX 5070 Ti

1. В оболочке запущенного процесса Ollama оставить `OLLAMA_HOST=127.0.0.1:11434`. Загрузить модель через `ollama pull gemma4:12b-it-qat`. После первого запуска сверить размещение модели командой `ollama ps`. Скорость и наличие GPU-выгрузки зафиксировать после фактического прогона.
2. На том же компьютере задать `KARMAN_OLLAMA_MODEL=gemma4:12b-it-qat`. Сгенерировать случайный токен и сохранить его в безопасном хранилище. В PowerShell можно присвоить значение без вывода: `$env:KARMAN_OLLAMA_TOKEN = node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Запустить `npm run advice:gateway`. Шлюз слушает только `127.0.0.1:11435`.
3. В отдельной оболочке запустить ngrok с назначенным HTTPS-адресом. Перед публикацией оставить включённым ограничение маршрута и выключить инспектор запросов. [Agent Endpoint](https://ngrok.com/docs/gateway/endpoints/http) · [Поля HTTP-запроса для политики](https://ngrok.com/docs/gateway/traffic-policy/variables/req)

   ```powershell
   ngrok http http://127.0.0.1:11435 --url=https://ваш-домен-ngrok --traffic-policy-file=scripts/ngrok-ollama-policy.yml --inspect=false
   ```

HTTPS принимает только `POST /api/chat`. Bearer-токен проверяет шлюз до передачи запроса Ollama. Шлюз пересобирает допустимый запрос сам, фиксирует локальный upstream и разрешённую модель, ограничивает тело и обслуживает один запрос одновременно. В Vercel токен задан серверной переменной, поэтому в браузере его нет. Перед использованием через интернет проверить 401 без токена и с неверным токеном, 404 для `/api/tags` и `/api/generate`, отказ для GET и рабочий структурированный ответ с токеном. Токен, заголовок и содержимое служебных ответов не включать в журнал. [ngrok о защите HTTP-эндпоинтов](https://ngrok.com/docs/gateway/traffic-policy/examples/add-authentication)

Для `context-v2` установить на ПК `lib/ollama-request.mjs` и `scripts/ollama-gateway.mjs` из той же версии, что и приложение. Перезапустить только обычный процесс шлюза, сохранив токен, модель, Ollama и ngrok. Шлюз восстанавливает системную инструкцию и схему ответа из своей локальной копии. Старый комплект, успешно принимающий коды, может отклонять финансовый контекст до вызова модели. Не запускать диагностическую обёртку с записью входных данных. [Контракт и проверка](karman-advice.md#текущий-контракт-context-v2)

## Переменные приложения

| Переменная | Значение |
| --- | --- |
| `KARMAN_ADVICE_ENABLED` | `true` для включения совета; рабочему сценарию также нужны режим Supabase и `KARMAN_BUDGET_V2=true`. |
| `KARMAN_OLLAMA_URL` | Полный адрес `/api/chat`. Для сервера на компьютере Ollama — `http://127.0.0.1:11434/api/chat`, для Vercel — HTTPS-адрес шлюза. |
| `KARMAN_OLLAMA_MODEL` | `gemma4:12b-it-qat`. Для смены модели обновить приложение и шлюз, а затем повторить оценку. |
| `KARMAN_OLLAMA_TOKEN` | Один секрет на шлюзе и в серверных переменных Vercel. Для прямого локального вызова Ollama не требуется. |
| `KARMAN_OLLAMA_TIMEOUT_MS` | По умолчанию 30000 мс. Допустимо 1000–90000 мс. При таймауте или ошибке рассчитанный итог остаётся доступен. |
| `KARMAN_ADVICE_DEMO` | `true` только в демонстрационной среде. URL `/purchase-check?advice=loading`, `?advice=error`, `?advice=timeout`. Демонстрация не запрашивает Ollama и данные бюджета. |

## Оценка и порядок выкладки

- Фактический прогон студента 16 декабря 2026 года дал 10 из 10 успешных ответов исходного набора. Приложены ответы модели и сверка с требованиями защиты. [Отчёт оценки](../llm-evals.md)
- [Десять запросов и правила оценки](karman-advice-eval.json) зафиксированы в коммите `2b3dfc0` до прогона. На компьютере с Ollama запустить `npm run test:advice:live` с адресом и моделью из таблицы. Сохранить строку по каждому случаю и итог, дату, модель и среду. Для проверки через шлюз запустить ту же команду с HTTPS-адресом и токеном. Обычные unit- и браузерные тесты используют контролируемые ответы и не засчитываются как оценка модели.
- Перед облачной выкладкой завершить [репетицию КТ-4](../deployment.md#репетиция-кт-4-с-открытым-pr-2). Сохранить Deployment ID и smoke до отката, на предыдущем деплое и после **Undo Rollback**. Подтверждение автоматического выпуска — следующий согласованный деплой из Git с привязкой к Production-домену, ссылкой на запуск и новым Deployment ID. Ручной Redeploy служит проверкой готовности деплоя.
- После этого отдельно согласовать [миграции бюджета](budget-rollout.md) и Preview с защищённым шлюзом. Активацию Production и слияние PR проводить после согласования.

## Preview на Vercel

16 декабря публичная проверка шлюза дала HTTP 401 для `POST /api/chat` без токена и HTTP 404 для `GET /api/chat`, `GET /api/tags` и `POST /api/generate`. Авторизованный прогон на ПК подтверждён отчётом 10/10. Вызов из Vercel предстоит проверить после настройки Preview.

Миграции тестового проекта `karman-preview` применены. В **Settings → Environment Variables** проекта Vercel выбрать **Preview** и ограничить переменные веткой `feat/purchase-affordability`. Репетиция КТ-4 и переключение итогового Production остаются отдельными этапами. [Настройка переменных Preview по веткам](https://vercel.com/docs/environment-variables#preview-environment-variables)

| Серверная переменная | Значение для этого Preview |
| --- | --- |
| `KARMAN_ADVICE_ENABLED` | `true` |
| `KARMAN_OLLAMA_URL` | `https://tricky-marital-tightwad.ngrok-free.dev/api/chat` |
| `KARMAN_OLLAMA_MODEL` | `gemma4:12b-it-qat` |
| `KARMAN_OLLAMA_TOKEN` | Тот же Bearer-токен, с которым запущен шлюз на ПК. Хранить как Secret. [Хранение секретов](https://vercel.com/docs/environment-variables/sensitive-environment-variables) |
| `KARMAN_OLLAMA_TIMEOUT_MS` | `30000`, как в фактическом прогоне. Можно оставить значение по умолчанию. |
| `KARMAN_ADVICE_DEMO` | `true` для показа состояний по демонстрационным URL. |
| `KARMAN_BUDGET_V2` | `true` в Preview с новой схемой бюджета. |
| `KARMAN_DATA_MODE` | `supabase` |
| `SUPABASE_URL` | `https://xwjeieziirohuafpbxet.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key проекта `karman-preview`. Взять из выданного файла доступа или из проекта Supabase. |

После сохранения сделать новый Preview выбранной ветки: действующий деплой переменные не подхватит. Оставить ПК, Ollama, шлюз и ngrok запущенными. Проверить под обычной учётной записью итог покупки и «Получить совет». Затем открыть `/purchase-check?advice=loading`, `?advice=error` и `?advice=timeout`. Для передачи ссылки преподавателю проверить доступ к этому Preview. [Применение изменений в следующем деплое](https://vercel.com/docs/environment-variables)
