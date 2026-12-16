import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { summarizeBudget, type BudgetSnapshot } from "@/lib/budget";

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-000000000003";
const card = "00000000-0000-4000-8000-000000000011";
const pocketRequest = "00000000-0000-4000-8000-000000000021";
const request = "00000000-0000-4000-8000-000000000031";
const rentRequest = "00000000-0000-4000-8000-000000000041";
const payRequest = "00000000-0000-4000-8000-000000000042";
const topUpRequest = "00000000-0000-4000-8000-000000000043";
const oldExpense = "00000000-0000-4000-8000-000000000051";

const migrations = [
  "20261213000100_expenses_and_access.sql", "20261213000200_guard_expense_balances.sql",
  "20261213000300_delete_unused_categories.sql", "20261216000100_budget_planning.sql",
  "20261216000200_enable_budget_writes.sql",
];

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    insert into auth.users values ('${owner}'), ('${other}'), ('${admin}');
  `);
  for (const name of migrations.slice(0, 3)) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"));
  }
  await db.exec(`
    insert into private.user_roles values ('${admin}', 'admin');
    insert into public.accounts (id,user_id,name,opening_balance_kopecks) values ('${card}','${owner}','Основная карта',2000125);
    insert into public.operations (id,user_id,account_id,category_id,amount_kopecks,title,occurred_on)
    select '${oldExpense}','${owner}','${card}',id,125,'Метро',date '2026-01-01' from public.categories where code='transport';
  `);
  await db.exec(await readFile(new URL(`../../supabase/migrations/${migrations[3]}`, import.meta.url), "utf8"));
  await expect(as(owner, "select public.create_budget_account($1,$2,$3)", [card, "Основная карта", 0]))
    .rejects.toMatchObject({ code: "42501" });
  await db.exec(await readFile(new URL(`../../supabase/migrations/${migrations[4]}`, import.meta.url), "utf8"));
  const legacyPocket = await as<{ id: string }>(owner, savePocket, [randomUUID(), card, "Старый карман", 100, null]);
  await as(owner, adjust, [legacyPocket[0].id, 1, randomUUID()]);
  const before = await snapshot();
  for (const name of ["20261216000300_budget_workflows.sql", "20261216000400_budget_schedules.sql", "20261216000500_category_limits.sql",
    "20261216000600_recurring_expenses_and_income_confirmation.sql"]) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"));
  }
  const after = await snapshot();
  expect(after.accounts).toEqual(before.accounts);
  expect(after.pockets).toEqual(before.pockets);
  expect(after.allocations).toEqual([{ account_id: card, pocket_id: legacyPocket[0].id, saved_kopecks: 1 }]);
  await as(owner, adjust, [legacyPocket[0].id, -1, randomUUID()]);
}, 30_000);

afterAll(() => db.close());

async function as<T>(identity: string | null, sql: string, args: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec(identity ? "set local role authenticated" : "set local role anon");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [identity ?? ""]);
    return (await tx.query<T>(sql, args)).rows;
  });
}

async function snapshot(identity = owner) {
  const [result] = await as<{ budget: BudgetSnapshot }>(identity, "select public.budget_snapshot() as budget");
  return result.budget;
}

const today = "(statement_timestamp() at time zone 'Europe/Moscow')::date";
const adjust = "select public.adjust_savings_pocket($1,$2,$3)";
const change = "select public.change_budget_plan($1,$2)";
const createAccount = "select public.create_budget_account($1,$2,$3) as id";
const savePocket = "select public.save_savings_pocket($1,$2,$3,$4,$5) as id";
const savePlan = `select public.save_budget_plan($1,$2,$3,$4,${today}+1,$5,$6,
  (select id from public.categories where code=case when $2='expense' then 'home' else '' end),$7,$8) as id`;
const ordinaryExpense = `
  insert into public.operations (account_id,category_id,title,amount_kopecks,occurred_on)
  select $1,id,'Покупка',$2,${today} from public.categories where code='other'
`;

test("миграция сохраняет старый расход и проводит резерв, расходы, поступление и накопления ровно один раз", async () => {
  expect(summarizeBudget(await snapshot()).balance).toBe(2_000_000);
  expect(await as(owner, "select id,plan_id from public.operations")).toEqual([{ id: oldExpense, plan_id: null }]);
  const [{ id: pocket }] = await as<{ id: string }>(owner, savePocket, [pocketRequest, card, "Поездка", 1_000_000, null]);
  await as(owner, adjust, [pocket, 300_000, request]);
  await as(owner, adjust, [pocket, 300_000, request]);
  await expect(as(owner, adjust, [pocket, 300_001, request])).rejects.toMatchObject({
    code: "P0001", message: "budget_request_conflict",
  });
  const [{ id: rent }] = await as<{ id: string }>(owner, savePlan, [rentRequest, "expense", "Аренда", 500_000, card, null, true, null]);
  const [{ id: pay }] = await as<{ id: string }>(owner, savePlan, [payRequest, "income", "Зарплата", 400_000, card, null, false, null]);
  const [{ id: topUp }] = await as<{ id: string }>(owner, savePlan, [topUpRequest, "savings", "Копилка", 100_000, card, pocket, false, null]);
  expect(summarizeBudget(await snapshot())).toEqual({
    balance: 2_000_000, saved: 300_000, reserved: 500_000, plannedExpenses: 500_000, available: 1_200_000,
  });
  await expect(as(owner, ordinaryExpense, [card, 1_200_001])).rejects.toMatchObject({
    code: "P0001", message: "insufficient_budget_balance",
  });
  await as(owner, change, [rent, "complete"]);
  await as(owner, change, [rent, "complete"]);
  expect(summarizeBudget(await snapshot())).toMatchObject({ balance: 1_500_000, reserved: 0, available: 1_200_000 });
  await as(owner, change, [pay, "complete"]);
  await as(owner, change, [topUp, "complete"]);
  expect(summarizeBudget(await snapshot())).toMatchObject({ balance: 1_900_000, saved: 400_000, available: 1_500_000 });
  expect(await as(owner, "delete from public.operations where plan_id=$1 returning id", [pay])).toEqual([]);
  expect(await as(owner, "update public.operations set amount_kopecks=1 where plan_id=$1 returning id", [rent])).toEqual([]);
  expect(await as(owner, "select kind from public.operations where plan_id=$1", [pay])).toEqual([{ kind: "income" }]);
  await as(owner, change, [rent, "undo"]);
  expect(summarizeBudget(await snapshot())).toMatchObject({ balance: 2_400_000, reserved: 500_000, available: 1_500_000 });
  await as(owner, change, [rent, "cancel"]);
  expect(summarizeBudget(await snapshot())).toMatchObject({ reserved: 0, available: 2_000_000 });
  await as(owner, ordinaryExpense, [card, 1_800_000]);
  await expect(as(owner, change, [pay, "undo"])).rejects.toMatchObject({
    code: "P0001", message: "insufficient_budget_balance",
  });
  expect((await snapshot()).plans.find((item) => item.id === pay)?.status).toBe("completed");
  expect(await as(owner, "select kind from public.operations where plan_id=$1", [pay])).toEqual([{ kind: "income" }]);
});

test("счета создаются владельцем, политики не раскрывают карманы и планы", async () => {
  const cardRequest = "00000000-0000-4000-8000-000000000012";
  const [{ id: newCard }] = await as<{ id: string }>(other, createAccount, [cardRequest, "Наличные", 0]);
  expect(newCard).not.toBe(cardRequest);
  expect(await as(other, createAccount, [cardRequest, "Наличные", 0])).toEqual([{ id: newCard }]);
  expect((await snapshot(other)).accounts).toEqual([{
    id: newCard, name: "Наличные", balance_kopecks: 0, saved_kopecks: 0, reserved_kopecks: 0,
  }]);
  const owned = await snapshot();
  const pocket = owned.pockets.find(({ title }) => title === "Поездка")!.id;
  const topUp = owned.plans.find(({ title }) => title === "Копилка")!.id;
  await expect(as(other, savePocket, [pocket, card, "Чужой", 1, null])).rejects.toMatchObject({ code: "23503" });
  await expect(as(other, change, [topUp, "undo"])).rejects.toMatchObject({ code: "P0001", message: "budget_item_missing" });
  await expect(as(admin, createAccount, [card, "Администратор", 0])).rejects.toMatchObject({ code: "42501" });
  await expect(as(null, "select public.budget_snapshot()")).rejects.toMatchObject({ code: "42501" });
  await expect(as(owner, "update public.savings_pockets set saved_kopecks=0")).rejects.toMatchObject({ code: "42501" });
  expect((await snapshot(other)).pockets).toEqual([]);
  expect((await snapshot(other)).plans).toEqual([]);
  expect(await snapshot(admin)).toMatchObject({ accounts: [], pockets: [], plans: [] });

  const funded = "00000000-0000-4000-8000-000000000013";
  await as(other, createAccount, [funded, "Резервный счёт", 100_000]);
  await expect(as(other, ordinaryExpense, [newCard, 1])).rejects.toMatchObject({
    code: "P0001", message: "insufficient_account_balance",
  });
  expect(summarizeBudget(await snapshot(other)).available).toBe(100_000);
});

test("ключи повторов изолированы по владельцу, действие не использует клиентский UUID как ID строки", async () => {
  const shared = "00000000-0000-4000-8000-000000000090";
  for (const [sql, args] of [
    [createAccount, ["Общий ключ", 0]],
    [savePocket, ["Собственный карман", 100, null]],
    [savePlan, ["income", "Собственный план", 100, null, false, null]],
  ] as const) {
    const accountOf = async (identity: string) => (await snapshot(identity)).accounts[0].id;
    const payload = async (identity: string) => {
      if (sql === savePocket) return [await accountOf(identity), ...args];
      if (sql === savePlan) return [...args.slice(0, 3), await accountOf(identity), ...args.slice(3)];
      return [...args];
    };
    const a = await payload(owner);
    const b = await payload(other);
    const [{ id: first }] = await as<{ id: string }>(owner, sql, [shared, ...a]);
    const [{ id: second }] = await as<{ id: string }>(other, sql, [shared, ...b]);
    expect(new Set([shared, first, second]).size).toBe(3);
    expect(await as(owner, sql, [shared, ...a])).toEqual([{ id: first }]);
    expect(await as(other, sql, [shared, ...b])).toEqual([{ id: second }]);
    const [{ id: usingForeignId }] = await as<{ id: string }>(other, sql, [first, ...b]);
    expect(new Set([first, second, usingForeignId]).size).toBe(3);
    const changed: unknown[] = [...a];
    changed[sql === createAccount ? 1 : 2] = 999;
    await expect(as(owner, sql, [shared, ...changed]))
      .rejects.toMatchObject({ code: "P0001", message: "budget_request_conflict" });
  }
  await expect(as(owner, "select result_id from private.budget_write_requests"))
    .rejects.toMatchObject({ code: "42501" });
});

test("редактирование одинаково отвечает для чужой и отсутствующей записи, устаревший повтор не перезаписывает правки", async () => {
  const key = "00000000-0000-4000-8000-000000000094";
  const later = "00000000-0000-4000-8000-000000000095";
  const missing = "00000000-0000-4000-8000-000000000096";
  const a = await snapshot();
  const b = await snapshot(other);
  const otherAccount = b.accounts[0].id;
  const pocket = a.pockets.find(({ title }) => title === "Поездка")!;
  const plan = a.plans.find(({ title, status }) => title === "Собственный план" && status === "pending")!;
  for (const target of [pocket.id, missing]) {
    await expect(as(other, savePocket, [key, otherAccount, "Попытка", 1, target]))
      .rejects.toMatchObject({ code: "P0001", message: "budget_item_missing" });
  }
  for (const target of [plan.id, missing]) {
    await expect(as(other, savePlan, [key, "income", "Попытка", 1, otherAccount, null, false, target]))
      .rejects.toMatchObject({ code: "P0001", message: "budget_item_missing" });
  }
  const firstEdit = [key, "income", "Первая правка", 111, plan.account_id, null, false, plan.id];
  await expect(as(owner, savePlan, firstEdit)).resolves.toEqual([{ id: plan.id }]);
  await expect(as(owner, savePlan, [later, "income", "Вторая правка", 222, plan.account_id, null, false, plan.id]))
    .resolves.toEqual([{ id: plan.id }]);
  await expect(as(owner, savePlan, firstEdit)).resolves.toEqual([{ id: plan.id }]);
  expect((await snapshot()).plans.find(({ id }) => id === plan.id))
    .toMatchObject({ title: "Вторая правка", amount_kopecks: 222 });
});

test("деньги одного кармана распределены по счетам, повтор и чужая сессия не меняют остатки", async () => {
  const [{ id: wallet }] = await as<{ id: string }>(owner, createAccount, [randomUUID(), "Кошелёк", 5_000]);
  const [{ id }] = await as<{ id: string }>(owner, savePocket, [randomUUID(), card, "Общий карман", 10_000, null]);
  const allocate = "select public.adjust_pocket_account($1,$2,$3,$4)";
  const key = randomUUID();
  await as(owner, allocate, [id, wallet, 2_500, key]);
  await as(owner, allocate, [id, wallet, 2_500, key]);
  await as(owner, allocate, [id, card, 2_000, randomUUID()]);
  await expect(as(owner, allocate, [id, card, -2_001, randomUUID()]))
    .rejects.toMatchObject({ message: "insufficient_pocket_balance" });
  await expect(as(owner, ordinaryExpense, [wallet, 2_501])).rejects.toMatchObject({ message: "insufficient_account_balance" });
  await expect(as(other, allocate, [id, wallet, 1, randomUUID()])).rejects.toMatchObject({ message: "budget_item_missing" });
  expect((await snapshot()).pockets.find((pocket) => pocket.id === id)?.saved_kopecks).toBe(4_500);
  expect((await snapshot()).accounts.find((account) => account.id === wallet)?.saved_kopecks).toBe(2_500);
  expect((await snapshot(other)).allocations).toEqual([]);
  expect((await snapshot(admin)).allocations).toEqual([]);
});

test("графики создают отдельные планы, исполнение и откат не дублируют факт", async () => {
  const pocketKey = randomUUID();
  const save = `select public.save_pocket_with_schedule($1,$2,'Учёба',100000,null,5000,'weekly',${today}+1) as id`;
  const [{ id: pocket }] = await as<{ id: string }>(other, save, [pocketKey, (await snapshot(other)).accounts[0].id]);
  expect(await as(other, save, [pocketKey, (await snapshot(other)).accounts[0].id])).toEqual([{ id: pocket }]);
  const income = `select public.save_income_schedule($1,'Зарплата',15000,${today}+1,$2)`;
  const second = Number((await snapshot(other)).today.slice(-2));
  const key = randomUUID();
  await as(other, income, [key, second]);
  await as(other, income, [key, second]);
  const before = await snapshot(other);
  expect(before.schedules).toHaveLength(2);
  expect(before.plans.filter((plan) => plan.schedule_id && plan.pocket_id === pocket).length).toBeGreaterThan(45);
  const generated = before.plans.find((plan) => plan.schedule_id && plan.kind === "income")!;
  expect(generated.account_id).toBeNull();
  const execute = "select public.confirm_budget_plan($1,$2,$3,$4,$5)";
  await expect(as(owner, execute, [generated.id, "complete", card, null, 12_500])).rejects.toMatchObject({ message: "budget_item_missing" });
  await expect(as(other, execute, [generated.id, "complete", before.accounts[0].id, null, 0]))
    .rejects.toMatchObject({ message: "invalid_actual_income" });
  await as(other, execute, [generated.id, "complete", before.accounts[0].id, null, 12_500]);
  await as(other, execute, [generated.id, "complete", before.accounts[0].id, null, 13_500]);
  const completed = await snapshot(other);
  expect(summarizeBudget(completed).balance).toBe(summarizeBudget(before).balance + 12_500);
  expect(completed.plans.find((plan) => plan.id === generated.id)).toMatchObject({
    amount_kopecks: 15_000, actual_kopecks: 12_500, status: "completed",
  });
  expect(completed.plans.find((plan) => plan.schedule_id === generated.schedule_id && plan.status === "pending")?.amount_kopecks).toBe(15_000);
  expect(await as(other, "select amount_kopecks from public.operations where plan_id=$1", [generated.id])).toEqual([{ amount_kopecks: 12_500 }]);
  await as(other, execute, [generated.id, "undo", null, null, null]);
  expect((await snapshot(other)).plans.find((plan) => plan.id === generated.id)).toMatchObject({ account_id: null, status: "pending" });
  expect(summarizeBudget(await snapshot(other)).balance).toBe(summarizeBudget(before).balance);
  expect((await snapshot(admin)).schedules).toEqual([]);
});

test("добровольный график расходов сохраняет первый план, следующие платежи и изоляцию", async () => {
  const [{ id: plan }] = await as<{ id: string }>(owner,
    `select public.save_flexible_plan($1,null,'expense','Аренда',100,${today}+1,null) as id`, [randomUUID()]);
  const create = `select public.save_expense_schedule($1,$2,$3,$4,$5,${today}+1)`;
  const args = [randomUUID(), null, plan, "Аренда", 100];
  await expect(as(other, create, args)).rejects.toMatchObject({ message: "budget_item_missing" });
  await as(owner, create, args);
  await as(owner, create, args);
  const data = await snapshot();
  const schedule = data.schedules?.find(({ title }) => title === "Аренда")!;
  const generated = data.plans.filter(({ schedule_id }) => schedule_id === schedule.id);
  expect(generated).toHaveLength(12);
  expect(generated[0]).toMatchObject({ id: plan, account_id: null, reserve_now: false, kind: "expense" });
  expect((await snapshot(other)).schedules?.map(({ id }) => id)).not.toContain(schedule.id);
  const [, next] = generated;
  expect(next.due_on > generated[0].due_on).toBe(true);
  await as(owner, "select public.save_expense_schedule($1,$2,null,null,null,null)", [randomUUID(), schedule.id]);
  expect((await snapshot()).plans.filter(({ schedule_id }) => schedule_id === schedule.id)).toEqual([]);
});

test("лимит отражает расход текущего месяца, превышение и удаление не меняют финансовые записи", async () => {
  const budgetBefore = summarizeBudget(await snapshot(other));
  const [{ id: account }] = await as<{ id: string }>(other, createAccount, [randomUUID(), "Транспорт", 100_000]);
  const [{ id: category }] = await as<{ id: string }>(other, "select id from public.categories where code='other'");
  const limit = "select public.save_category_limit($1,$2,$3,$4)";
  await as(other, limit, [randomUUID(), null, category, 10_000]);
  await as(other, ordinaryExpense, [account, 10_001]);
  const after = await snapshot(other);
  expect(after.limits).toMatchObject([{ limit_kopecks: 10_000, spent_kopecks: 10_001 }]);
  expect((await snapshot(owner)).limits).toEqual([]);
  expect((await snapshot(admin)).limits).toEqual([]);
  expect(summarizeBudget(after).balance).toBe(budgetBefore.balance + 89_999);
  await as(other, limit, [randomUUID(), after.limits![0].id, null, null]);
  expect((await snapshot(other)).limits).toEqual([]);
  expect(summarizeBudget(await snapshot(other))).toEqual(summarizeBudget(after));
});

test("обычный план расхода без счёта и категории получает их только при исполнении", async () => {
  const create = `select public.save_flexible_plan($1,null,$2,'Продукты',100,${today}+1,null) as id`;
  await expect(as(owner, create, [randomUUID(), "savings"])).rejects.toMatchObject({ code: "23514" });
  const [{ id }] = await as<{ id: string }>(owner, create, [randomUUID(), "expense"]);
  expect((await snapshot()).plans.find((plan) => plan.id === id)).toMatchObject({ account_id: null, category_id: null });
  const execute = "select public.execute_budget_plan($1,$2,$3,$4)";
  const [{ id: category }] = await as<{ id: string }>(owner, "select id from public.categories where code='home'");
  await expect(as(owner, execute, [id, "complete", card, null])).rejects.toMatchObject({ message: "invalid_plan_category" });
  await as(owner, execute, [id, "complete", card, category]);
  expect((await snapshot()).plans.find((plan) => plan.id === id)).toMatchObject({ account_id: card, category_id: category, status: "completed" });
  await as(owner, execute, [id, "undo", null, null]);
  expect((await snapshot()).plans.find((plan) => plan.id === id)).toMatchObject({ account_id: null, category_id: null, status: "pending" });
});
