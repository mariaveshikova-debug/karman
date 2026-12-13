import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, test } from "vitest";

const userA = "00000000-0000-4000-8000-000000000001";
const userB = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-000000000003";
const accountA = "00000000-0000-4000-8000-000000000011";
const accountB = "00000000-0000-4000-8000-000000000012";
const expenseB = "00000000-0000-4000-8000-000000000022";
const db = new PGlite();

beforeAll(async () => {
  // Supabase supplies these objects. Emulate only the identity input to PostgreSQL.
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    insert into auth.users (id) values ('${userA}'), ('${userB}'), ('${admin}');
  `);
  const migration = new URL("../../supabase/migrations/20261213000100_expenses_and_access.sql", import.meta.url);
  await db.exec(await readFile(migration, "utf8"));
  for (const name of ["20261213000200_guard_expense_balances.sql", "20261213000300_delete_unused_categories.sql"]) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8"));
  }
  await db.exec(`
    insert into private.user_roles values ('${admin}', 'admin');
    insert into public.accounts (id, user_id, name, opening_balance_kopecks) values
      ('${accountA}', '${userA}', 'A', 100000), ('${accountB}', '${userB}', 'B', 200000);
    insert into public.operations (id, user_id, account_id, category_id, amount_kopecks, title, occurred_on)
    select '${expenseB}', '${userB}', '${accountB}', id, 1000, 'Expense B', date '2026-01-01'
    from public.categories where code = 'other';
  `);
}, 25_000);

afterAll(() => db.close());

function as<T>(identity: string | null, sql: string, values: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.exec(identity === null ? "set local role anon" : "set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [identity ?? ""]);
    return (await tx.query<T>(sql, values)).rows;
  });
}

const insertExpense = `
  insert into public.operations (account_id, category_id, amount_kopecks, title, occurred_on)
  select $1, id, $2, $3, $4
  from public.categories where code = 'groceries'
  returning id, amount_kopecks::integer
`;
const budget = "select has_accounts, total_kopecks::integer from public.expense_budget()";

test("КТ-4: расход 1 000 ₽ нельзя увеличить до 1 500 ₽ при недостаточном остатке", async () => {
  const [created] = await as<{ id: string }>(userA, insertExpense, [accountA, 100000, "Редактирование", "2026-01-01"]);
  try {
    await expect(as(userA, "update public.operations set amount_kopecks = 150000 where id = $1 returning id", [created.id]))
      .rejects.toMatchObject({ code: "P0001", message: "insufficient_budget_balance" });
    expect(await as(userA, "select amount_kopecks::integer from public.operations where id = $1", [created.id]))
      .toEqual([{ amount_kopecks: 100000 }]);
    expect(await as(userA, budget)).toEqual([{ has_accounts: true, total_kopecks: 0 }]);
  } finally {
    await as(userA, "delete from public.operations where id = $1", [created.id]);
  }
});

test("A выполняет CRUD своего расхода, бюджет изменяется в копейках", async () => {
  const [created] = await as<{ id: string; amount_kopecks: number }>(userA, insertExpense, [
    accountA, 12550, "Expense A", "2026-01-01",
  ]);
  expect(created.amount_kopecks).toBe(12550);
  expect(await as(userA, "select id from public.operations")).toEqual([{ id: created.id }]);
  expect(await as(userA, budget)).toEqual([{ has_accounts: true, total_kopecks: 87450 }]);
  expect(await as(userA, "update public.operations set amount_kopecks = 20001 where id = $1 returning id", [created.id]))
    .toEqual([{ id: created.id }]);
  expect(await as(userA, budget)).toEqual([{ has_accounts: true, total_kopecks: 79999 }]);
  expect(await as(userA, "delete from public.operations where id = $1 returning id", [created.id]))
    .toEqual([{ id: created.id }]);
  expect(await as(userA, budget)).toEqual([{ has_accounts: true, total_kopecks: 100000 }]);
});

test("гость и администратор не видят личные записи", async () => {
  await expect(as(null, "select id from public.operations")).rejects.toMatchObject({ code: "42501" });
  await expect(as(null, insertExpense, [accountA, 1, "Anonymous", "2026-01-01"])).rejects.toMatchObject({ code: "42501" });
  expect(await as(admin, "select public.is_app_admin() as admin")).toEqual([{ admin: true }]);
  expect(await as(admin, "select id from public.operations")).toEqual([]);
  expect(await as(admin, budget)).toEqual([{ has_accounts: false, total_kopecks: 0 }]);
});

test("A не читает и не меняет строку Б, Б сохраняет строку и сумму", async () => {
  expect(await as(userA, "select id from public.operations where id = $1", [expenseB])).toEqual([]);
  expect(await as(userA, "update public.operations set title = 'Blocked' where id = $1 returning id", [expenseB]))
    .toEqual([]);
  expect(await as(userA, "delete from public.operations where id = $1 returning id", [expenseB])).toEqual([]);
  expect(await as(userB, "select id, title from public.operations")).toEqual([{ id: expenseB, title: "Expense B" }]);
  expect(await as(userB, budget)).toEqual([{ has_accounts: true, total_kopecks: 199000 }]);
  await expect(as(userA, insertExpense, [accountB, 1, "Foreign account", "2026-01-01"]))
    .rejects.toMatchObject({ code: "23503" });
  await expect(as(userA, "update public.operations set user_id = $1", [userB]))
    .rejects.toMatchObject({ code: "42501" });
});

test("назначение роли закрыто, справочник изменяет только администратор", async () => {
  await expect(as(userA, "insert into private.user_roles values ($1, 'admin')", [userA]))
    .rejects.toMatchObject({ code: "42501" });
  expect(await as(userA, "select public.is_app_admin() as admin")).toEqual([{ admin: false }]);
  await expect(as(userA, "insert into public.categories (code, name) values ('blocked', 'Blocked')"))
    .rejects.toMatchObject({ code: "42501" });
  expect(await as(admin, "insert into public.categories (code, name) values ('course-test', 'Test') returning code"))
    .toEqual([{ code: "course-test" }]);
  expect(await as(admin, "update public.categories set is_active = false where code = 'course-test' returning is_active"))
    .toEqual([{ is_active: false }]);
  await expect(as(userA, insertExpense.replace("'groceries'", "'course-test'"), [
    accountA, 10, "Archived category", "2026-01-01",
  ])).rejects.toMatchObject({ code: "23514" });
});

test("PostgreSQL отклоняет нулевую сумму, пустое название и будущую дату", async () => {
  for (const [amount, title, date] of [[0, "Test", "2026-01-01"], [1, " ", "2026-01-01"], [1, "Test", "9999-12-31"]]) {
    await expect(as(userA, insertExpense, [accountA, amount, title, date])).rejects.toMatchObject({ code: "23514" });
  }
});

test("нельзя превысить остаток отдельного счёта или перенести расход на счёт без средств", async () => {
  const second = "00000000-0000-4000-8000-000000000033";
  await db.query("insert into public.accounts values ($1,$2,'Второй',5000,now())", [second, userA]);
  const [created] = await as<{ id: string }>(userA, insertExpense, [accountA, 10000, "Перенос", "2026-01-01"]);
  try {
    await expect(as(userA, insertExpense, [second, 5001, "Недостаточно", "2026-01-01"]))
      .rejects.toMatchObject({ message: "insufficient_account_balance" });
    await expect(as(userA, "update public.operations set account_id = $1 where id = $2", [second, created.id]))
      .rejects.toMatchObject({ message: "insufficient_account_balance" });
    expect(await as(userA, "select account_id from public.operations where id = $1", [created.id]))
      .toEqual([{ account_id: accountA }]);
  } finally {
    await as(userA, "delete from public.operations where id = $1", [created.id]);
    await db.query("delete from public.accounts where id = $1", [second]);
  }
});

test("администратор удаляет только свободную категорию, расход сохраняется", async () => {
  const [used] = await db.query<{ id: string }>("select id from public.categories where code = 'other'").then((result) => result.rows);
  const [free] = await as<{ id: string }>(admin, "insert into public.categories (code,name) values ('deletion-fixture','Тест') returning id");
  const remove = "select public.delete_unused_category($1) as result";
  await expect(as(userA, remove, [free.id])).rejects.toMatchObject({ code: "42501" });
  expect(await as(admin, remove, [used.id])).toEqual([{ result: "in_use" }]);
  expect(await as(admin, remove, [free.id])).toEqual([{ result: "deleted" }]);
  expect(await as(userB, "select id from public.operations where id = $1", [expenseB])).toEqual([{ id: expenseB }]);
});
