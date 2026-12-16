import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { chromium, expect } from "@playwright/test";

// End-to-end browser run against local PostgreSQL, with a minimal Supabase HTTP layer.
// The application uses its regular browser, Server Actions and Supabase client.
const user = {
  id: "00000000-0000-4000-8000-000000000001", email: "owner@example.invalid",
  aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const tokenPart = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const expiration = Math.floor(Date.now() / 1000) + 3600;
const token = [
  tokenPart({ alg: "HS256", typ: "JWT" }),
  tokenPart({ exp: expiration, sub: user.id }),
  Buffer.alloc(32, 1).toString("base64url"),
].join(".");

const rpcArguments = {
  is_app_admin: [],
  budget_snapshot: [],
  create_budget_account: ["request_id", "account_name", "opening_kopecks"],
  save_pocket_with_schedule: ["request_id", "account_id", "pocket_title", "goal_kopecks", "target_pocket_id",
    "schedule_amount", "cadence", "starts_on"],
  adjust_pocket_account: ["pocket_id", "account_id", "delta_kopecks", "request_id"],
  save_flexible_plan: ["request_id", "target_id", "plan_kind", "plan_title", "plan_amount", "plan_date", "plan_pocket"],
  confirm_budget_plan: ["plan_id", "plan_action", "chosen_account", "chosen_category", "actual_amount"],
  save_expense_schedule: ["request_id", "target_schedule", "target_plan", "schedule_title", "schedule_amount", "starts_on"],
  save_income_schedule: ["request_id", "schedule_title", "schedule_amount", "starts_on", "second_day"],
  save_category_limit: ["request_id", "target_id", "category", "amount"],
};

const db = new PGlite();
let adviceStatus = 502;
let adviceCalls = 0;
let legacyAdviceGateway = false;
async function query(sql, values = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user.id]);
    return (await tx.query(sql, values)).rows;
  });
}

const api = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const path = url.pathname;
  const send = (status, body) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  try {
    if (path === "/api/chat") {
      const body = [];
      for await (const chunk of request) body.push(chunk);
      const payload = JSON.parse(Buffer.concat(body).toString());
      const input = JSON.parse(payload.messages[1].content);
      adviceCalls++;
      if (legacyAdviceGateway) {
        if (input.version) return send(400, { error: "Invalid advice input" });
        assert(!Object.hasOwn(input, "facts"));
        assert.equal(input.outcome, "risk");
        return send(200, { message: { content: '{"explanation":"limit_pressure","orderedOptions":["review_limits","lower_price"]}' } });
      }
      assert.equal(input.version, "context-v1");
      assert.equal(typeof input.facts.free_now, "number");
      assert.equal(typeof input.facts.planned_payments, "number");
      assert(!payload.messages[1].content.includes(user.email));
      assert(!payload.messages[1].content.includes("Наушники"));
      if (input.outcome === "risk") {
        assert.deepEqual(input.reasons, ["limit_pressure"]);
        assert.equal(input.facts.limit_headroom, 500000);
        const content = JSON.stringify({
          recommendation: "При свободных {{free_now}} покупка за {{purchase_cost}} уменьшит запас на расходы. Сохраните запас в пределах {{limit_headroom}}.",
          options: [
            { option: "review_limits", explanation: "Сверьте остаток лимитов {{limit_headroom}}, если ожидаете другие траты." },
            { option: "lower_price", explanation: "Выберите товар до {{lower_price}}, чтобы оставить больше свободных денег." },
          ],
        });
        return send(adviceStatus, { message: { content } });
      }
      assert.deepEqual(input.reasons, ["plan_forecast"]);
      assert.equal(input.facts.purchase_cost, 1500000);
      assert.equal(input.facts.planned_payments, 500000);
      const content = JSON.stringify({
        recommendation: "На покупку за {{purchase_cost}} при свободных {{free_now}} сейчас не хватит. Ориентируйтесь на поступление к выбранному дню.",
        options: [
          { option: "review_plans", explanation: "Проверьте ожидаемые поступления {{expected_income}} перед покупкой." },
          { option: "buy_as_planned", explanation: "К выбранному дню после покупки может остаться {{purchase_remainder}}." },
        ],
      });
      return setTimeout(() => send(adviceStatus, { message: { content } }), 350);
    }
    if (path === "/auth/v1/token") {
      return send(200, { access_token: token, refresh_token: "local-fixture", expires_in: 3600, token_type: "bearer", user });
    }
    if (path === "/auth/v1/user") return send(200, user);
    if (path === "/rest/v1/categories") return send(200, await query("select * from public.categories order by name"));
    if (path === "/rest/v1/accounts") return send(200, await query("select * from public.accounts order by name"));
    if (path === "/rest/v1/operations") {
      const kind = url.searchParams.get("kind")?.slice(3) ?? null;
      return send(200, await query("select * from public.operations where ($1::text is null or kind=$1) order by occurred_on desc", [kind]));
    }
    const name = path.split("/").at(-1);
    if (path.startsWith("/rest/v1/rpc/") && Object.hasOwn(rpcArguments, name)) {
      const body = [];
      for await (const chunk of request) body.push(chunk);
      const payload = JSON.parse(Buffer.concat(body).toString() || "{}");
      const keys = rpcArguments[name];
      const [row] = await query(
        `select public.${name}(${keys.map((_, index) => `$${index + 1}`).join(",")}) as value`,
        keys.map((key) => payload[key] ?? null),
      );
      return send(200, row.value || (name === "is_app_admin" ? false : null));
    }
    send(404, { message: "Маршрут не предусмотрен тестом" });
  } catch (error) {
    console.error(`Локальный API: ${path} ${error.code ?? ""} ${error.message}`);
    send(400, { code: error.code, message: error.message });
  }
});

async function start() {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    insert into auth.users values ('${user.id}');
  `);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, directory), "utf8"));
  }
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
}

function futureDate(today, days) {
  const date = new Date(today);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const snapshot = async () => (await query("select public.budget_snapshot() as value"))[0].value;

async function journey(page) {
  const today = (await snapshot()).today;
  const rentDate = futureDate(today, 1);
  const payday = futureDate(today, 2);
  await page.goto("/purchase-check");
  await expect(page).toHaveURL(/\/login$/);
  await page.locator("input[name=email]").fill(user.email);
  await page.locator("input[name=password]").fill("local-browser-fixture");
  await page.locator("button[type=submit]").click();
  await page.getByRole("link", { name: "Добавить счёт" }).click();
  await page.getByLabel("Название счёта").fill("Основная карта");
  await page.getByLabel("Начальный остаток").fill("20 000");
  await page.getByRole("button", { name: "Добавить счёт" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  await expect(page.getByRole("heading", { name: "Основная карта" })).toBeVisible();

  await page.goto("/pockets");
  await expect(page.getByLabel("Название цели")).toHaveCount(0);
  await expect(page.getByText("Карман", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Создать карман" }).click();
  await expect(page).toHaveURL("/pockets/new");
  const toggle = page.getByRole("switch", { name: "Добавить график пополнений" });
  await expect(page.locator("label").filter({ has: toggle })).toHaveCSS("column-gap", "8px");
  await expect(page.getByLabel("Периодичность")).toHaveCount(0);
  await toggle.click();
  await expect(page.getByLabel("Периодичность")).toBeVisible();
  await toggle.click();
  await expect(page.getByLabel("Периодичность")).toHaveCount(0);
  await page.getByLabel("Название цели").fill("Поездка");
  await page.getByLabel("Целевая сумма").fill("10 000");
  await page.getByRole("button", { name: "Создать карман" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  const { id: pocket } = (await snapshot()).pockets.find(({ title }) => title === "Поездка");
  await expect(page).toHaveURL(/\/pockets$/);
  await page.locator('a[href="/pockets/' + pocket + '"]').click();
  await expect(page).toHaveURL("/pockets/" + pocket);
  await expect(page.getByRole("heading", { level: 1, name: "Поездка", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "План пополнения" })).toHaveCount(0);
  await page.getByRole("link", { name: "Отложить деньги" }).click();
  await expect(page).toHaveURL(/\/reserve$/);
  await page.getByLabel("Сумма, ₽", { exact: true }).fill("3 000");
  await expect(page.getByLabel("Сумма, ₽", { exact: true })).toHaveValue("3 000");
  await page.getByRole("button", { name: "Отложить деньги" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  await expect(page.getByRole("progressbar", { name: "Прогресс накопления: Поездка" })).toHaveAttribute("value", "300000");
  const [{ id: card }] = (await snapshot()).accounts;
  await query(`select public.save_budget_plan($1,'expense','Аренда',500000,$2,$3,null,
    (select id from public.categories where code='home'),true,null)`, [randomUUID(), rentDate, card]);

  for (const plan of [
    { kind: "income", title: "Зарплата", amount: "4 000", date: payday },
    { kind: "savings", title: "Пополнение поездки", amount: "1 000", date: payday },
  ]) {
    await page.goto("/plans/form");
    await page.getByLabel("Тип плана").selectOption(plan.kind);
    await page.getByLabel("Название", { exact: true }).fill(plan.title);
    await page.getByLabel("Сумма, ₽").fill(plan.amount);
    await page.getByLabel("Дата", { exact: true }).fill(plan.date);
    await expect(page.getByLabel("Счёт", { exact: true })).toHaveCount(0);
    if (plan.kind === "savings") await page.getByRole("combobox", { name: "Карман", exact: true }).selectOption({ label: "Поездка" });
    await page.getByRole("button", { name: "Сохранить план" }).click();
    await page.getByRole("link", { name: "Готово" }).click();
    await expect(page.getByText(plan.title, { exact: true })).toBeVisible();
  }

  const rentBeforeEdit = (await snapshot()).plans.find(({ title }) => title === "Аренда");
  await page.getByText("Аренда", { exact: true }).click();
  await page.getByRole("link", { name: "Редактировать план" }).click();
  await expect(page.getByRole("heading", { name: "Редактировать план" })).toBeVisible();
  await page.getByLabel("Название", { exact: true }).fill("Аренда квартиры");
  await page.getByRole("button", { name: "Сохранить план" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  const before = await snapshot();
  assert.equal(before.plans.length, 3);
  assert.equal(before.plans.find(({ title }) => title === "Аренда квартиры").id, rentBeforeEdit.id);
  const history = () => query("select id,kind,amount_kopecks from public.operations order by id");
  const operationsBefore = await history();
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await expect(page.getByText(/^12\s000\s₽$/)).toBeVisible();
    await page.getByRole("link", { name: /По карману ли покупка/ }).click();
    await page.getByLabel("Что хотите купить?").fill("Наушники");
    await page.getByLabel("Стоимость").fill("14 000");
    await page.getByRole("button", { name: "Проверить покупку" }).click();
    await expect(page.getByRole("heading", { name: /^Не хватает 2/ })).toBeVisible();
    await expect(page.getByText(/сумма будет доступна к/)).toBeVisible();
    await page.getByRole("link", { name: "Проверить другую покупку" }).click();
    await page.getByLabel("Что хотите купить?").fill("Наушники");
    await page.getByLabel("Стоимость").fill("15 000");
    await page.getByLabel("Когда?").selectOption("date");
    await page.getByLabel("Дата покупки").fill(payday);
    await page.getByRole("button", { name: "Проверить покупку" }).click();
    await expect(page.getByRole("heading", { name: "Покупка по карману" })).toBeVisible();
    await expect(page.getByText(/^0\s₽$/)).toBeVisible();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log(`Прогноз и адаптивная оболочка на ${width} px`);
  }
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await history(), operationsBefore);
  await page.getByRole("button", { name: "Получить совет" }).click();
  await expect(page.getByRole("heading", { name: "Готовим совет…" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Не удалось получить совет" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Покупка по карману" })).toBeVisible();
  adviceStatus = 504;
  await page.getByRole("button", { name: "Повторить запрос совета" }).click();
  await expect(page.getByRole("heading", { name: /Совет занял больше времени/ })).toBeVisible();
  const salary = before.plans.find(({ title }) => title === "Зарплата");
  const updateSalary = (amount) => query(
    "select public.save_flexible_plan(gen_random_uuid(),$1,'income',$2,$3,$4,null)",
    [salary.id, salary.title, amount, salary.due_on],
  );
  await updateSalary(salary.amount_kopecks + 10000);
  const changedBudget = await snapshot();
  adviceStatus = 200;
  await page.getByRole("button", { name: "Повторить запрос совета" }).click();
  await expect(page.getByText(/Ориентируйтесь на поступление к выбранному дню/)).toBeVisible();
  await expect(page.getByText(/Проверьте ожидаемые поступления/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Открыть планы и уточнить даты или суммы" })).toBeVisible();
  await expect(page.getByText("Бюджет обновился. Показан актуальный результат.")).toBeVisible();
  await expect(page.getByText(/^100\s₽$/)).toBeVisible();
  assert.equal(adviceCalls, 3);
  assert.deepEqual(await snapshot(), changedBudget);
  await updateSalary(salary.amount_kopecks);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await history(), operationsBefore);
  await page.goto("/plans");
  await page.getByText("Аренда квартиры", { exact: true }).click();
  await page.getByLabel("Категория").selectOption({ label: "Дом" });
  await page.getByRole("button", { name: "Отметить выполненным" }).click();
  await expect(page.getByText("Выполнен", { exact: true })).toBeVisible();
  await page.goto("/accounts");
  await expect(page.getByText(/^15\s000\s₽$/)).toBeVisible();
  await expect(page.getByText(/^12\s000\s₽$/)).toBeVisible();
  await page.goto("/history");
  await expect(page.getByRole("heading", { name: "Аренда квартиры" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Связанный план" })).toBeVisible();
  assert.equal((await history()).length, 1);

  for (const [index, name] of ["Зарплата", "Пополнение поездки"].entries()) {
    await page.goto("/plans");
    const card = page.locator("details").filter({ has: page.getByText(name, { exact: true }) });
    await card.locator("summary").click();
    await card.getByLabel("Счёт", { exact: true }).selectOption({ label: "Основная карта" });
    await card.getByRole("button", { name: index === 0 ? "Подтвердить поступление" : "Отметить выполненным" }).click();
    await expect(page.getByText("Выполнен", { exact: true })).toHaveCount(index + 2);
  }
  await page.goto("/");
  await expect(page.getByText(/^15\s000\s₽$/)).toBeVisible();
  await expect(page.getByText(/^4\s000\s₽$/)).toBeVisible();
  await page.goto("/history");
  await page.getByRole("link", { name: "Доходы" }).click();
  await expect(page.getByRole("heading", { name: "Зарплата" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Аренда квартиры" })).toHaveCount(0);
  assert.equal((await history()).length, 2);
  await page.goto("/plans/budgets?add=1");
  await page.getByLabel("Категория", { exact: true }).selectOption({ label: "Дом" });
  await page.getByLabel("Лимит на месяц, ₽").fill("10 000");
  await page.getByRole("button", { name: "Сохранить бюджет" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  await expect(page.getByRole("progressbar", { name: "Использование лимита: Дом" })).toHaveAttribute("value", "500000");
  const tabs = page.getByRole("navigation", { name: "Разделы планирования" });
  await expect(tabs.getByRole("link", { name: "Бюджеты" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Бюджеты" })).toHaveCSS("background-color", "rgb(249, 253, 255)");
  await page.goto("/purchase-check");
  await page.getByLabel("Что хотите купить?").fill("Наушники");
  await page.getByLabel("Стоимость").fill("12 000");
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  await expect(page.getByRole("heading", { name: "Сейчас хватает, но есть риск" })).toBeVisible();
  await expect(page.getByText(/оставшийся запас по месячным лимитам/)).toBeVisible();
  await page.getByRole("button", { name: "Получить совет" }).click();
  await expect(page.getByRole("link", { name: "Проверить оставшиеся месячные лимиты" })).toBeVisible();
  legacyAdviceGateway = true;
  await page.goto("/purchase-check");
  await page.getByLabel("Что хотите купить?").fill("Наушники");
  await page.getByLabel("Стоимость").fill("12 000");
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  await page.getByRole("button", { name: "Получить совет" }).click();
  await expect(page.getByText(/Gemma выбрала варианты/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Проверить оставшиеся месячные лимиты" })).toBeVisible();
  assert.equal((await history()).length, 2);
  await page.goto("/plans/budgets");
  await expect(page.getByRole("link", { name: "Редактировать бюджет «Дом»" })).toBeVisible();
  const remove = page.getByRole("button", { name: "Удалить бюджет «Дом»" });
  await remove.click();
  const dialog = page.getByRole("dialog", { name: "Удалить бюджет?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await expect(remove).toBeVisible();
  await remove.click();
  await dialog.getByRole("button", { name: "Удалить бюджет", exact: true }).click();
  await expect(remove).toHaveCount(0);
  assert.equal((await history()).length, 2);
  await page.goto("/plans/income");
  await page.getByLabel("Название", { exact: true }).fill("Зарплата по графику");
  await page.getByLabel("Сумма одного поступления, ₽").fill("2 000");
  await page.getByLabel("Дата первого поступления").fill(payday);
  await page.getByRole("button", { name: "Сохранить график" }).click();
  await expect(page.getByRole("link", { name: "Готово" })).toBeVisible();
  assert((await snapshot()).schedules.length === 1);
  await page.goto("/pockets/" + pocket + "/edit");
  await page.getByLabel("Добавить график пополнений").check();
  await page.getByLabel("Сумма пополнения, ₽").fill("500");
  await page.getByLabel("Дата первого пополнения").fill(payday);
  await page.getByRole("button", { name: "Сохранить карман" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  await expect(page.getByRole("heading", { name: "План пополнения" })).toBeVisible();
  assert((await snapshot()).schedules.length === 2);
  await page.goto("/plans/form");
  await page.getByLabel("Название", { exact: true }).fill("Ежемесячная аренда");
  await page.getByLabel("Сумма, ₽").fill("1 500");
  await page.getByLabel("Дата", { exact: true }).fill(rentDate);
  await page.getByRole("switch", { name: "Повторять каждый месяц" }).click();
  await page.getByRole("button", { name: "Сохранить план" }).click();
  await page.getByRole("link", { name: "Готово" }).click();
  const rentBefore = (await snapshot()).plans.filter((plan) => plan.title === "Ежемесячная аренда");
  assert(rentBefore.length > 10);
  await expect(page.getByText("Ежемесячная аренда", { exact: true })).toHaveCount(1);
  const salaryRow = page.locator("details").filter({ has: page.getByText("Зарплата по графику", { exact: true }) });
  await expect(salaryRow).toHaveCount(1);
  await expect(salaryRow).toContainText(/≈\s*2\s000\s₽/);
  const nextSalary = (await snapshot()).plans.find((plan) => plan.title === "Зарплата по графику");
  const futurePayment = futureDate(today, 60);
  await query("select public.save_flexible_plan($1,null,'expense','Дальний платёж',10000,$2,null)", [randomUUID(), futurePayment]);
  await salaryRow.locator("summary").click();
  await salaryRow.getByLabel("Счёт", { exact: true }).selectOption({ label: "Основная карта" });
  await salaryRow.getByLabel("Фактически поступило, ₽").fill("1 800");
  await salaryRow.getByRole("button", { name: "Подтвердить поступление" }).click();
  await expect(salaryRow).toHaveCount(1);
  await expect(salaryRow).not.toContainText(new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC" }).format(new Date(nextSalary.due_on)));
  assert.deepEqual(await query("select amount_kopecks from public.operations where plan_id=$1", [nextSalary.id]), [{ amount_kopecks: 180000 }]);
  await page.getByText("Планы на более поздние даты", { exact: true }).click();
  await expect(page.getByText("Дальний платёж", { exact: true })).toBeVisible();
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [path, title] of [
      ["/pockets/new", "Создать карман"], ["/pockets/" + pocket, "Поездка"], ["/pockets/" + pocket + "/release", "Освободить деньги"],
      ["/plans", "Планирование"], ["/plans/form", "Новый план"], ["/plans/budgets", "Планирование"],
      ["/plans/income", "Регулярные поступления"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
      assert(await page.evaluate(() => {
        const main = document.querySelector("main");
        return document.documentElement.scrollWidth <= innerWidth && main.scrollWidth <= main.clientWidth + 1;
      }), `Горизонтальное переполнение на ${width} px: ${path}`);
    }
    console.log(`Карманы, планы, бюджеты и графики на ${width} px`);
  }
  for (const [mode, title] of [
    ["loading", "Готовим совет…"], ["error", "Не удалось получить совет"],
    ["timeout", "Совет занял больше времени, чем ожидалось"],
  ]) {
    await page.goto(`/purchase-check?advice=${mode}`);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
  }
  assert.equal(adviceCalls, 6);
  console.log("Совет: загрузка, ошибка, таймаут, повтор и демо-URL прошли; бюджет и история совпали.");
  console.log("Создание счёта, кармана и планов, проверка без записи, исполнение резерва и история прошли.");
}

let application;
let browser;
try {
  await start();
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  const baseURL = `http://127.0.0.1:${port}`;
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  application = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: resolve(process.argv[2] ?? "."),
    env: { ...process.env, KARMAN_DATA_MODE: "supabase", KARMAN_BUDGET_V2: "true",
      KARMAN_ADVICE_ENABLED: "true", KARMAN_ADVICE_DEMO: "true", KARMAN_OLLAMA_TOKEN: "",
      KARMAN_OLLAMA_URL: `http://127.0.0.1:${api.address().port}/api/chat`,
      SUPABASE_URL: `http://127.0.0.1:${api.address().port}`, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_fixture" },
    stdio: "ignore",
  });
  await expect.poll(async () => (await fetch(baseURL + "/api/health").catch(() => null))?.ok, { timeout: 15000 }).toBe(true);
  browser = await chromium.launch();
  const page = await browser.newPage({ baseURL, viewport: { width: 375, height: 844 } });
  page.on("pageerror", (error) => console.error(error.message));
  page.setDefaultTimeout(8000);
  try {
    await journey(page);
  } catch (error) {
    console.error(await page.locator("main").innerText().catch(() => ""));
    throw error;
  }
} finally {
  await browser?.close();
  application?.kill();
  api.close();
  await db.close();
}
