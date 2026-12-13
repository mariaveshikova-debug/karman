import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { SupabaseExpenseRepository, validateStoredExpense, type ExpenseDatabase } from "@/lib/supabase/expense-repository";

const id = "11d58941-3701-42a7-a6d0-41d722eba0f1";
const row = {
  id,
  kind: "expense",
  currency: "RUB",
  account_id: "88bf0690-898f-4019-afc1-d21fea61ff4f",
  category_id: "fca1694c-607f-42da-b5c9-03d7a09ea7d7",
  amount_kopecks: 12_550,
  title: "Поездка в метро",
  occurred_on: "2026-12-13",
  comment: "",
};
const draft = {
  type: "expense",
  currency: "RUB",
  accountId: row.account_id,
  categoryId: row.category_id,
  amountKopecks: row.amount_kopecks,
  title: row.title,
  date: row.occurred_on,
  comment: row.comment,
} as const;

function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = createClient<ExpenseDatabase>("https://karman.invalid", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  });
  return { fetch, repository: new SupabaseExpenseRepository(client) };
}

test("CRUD использует выбранную операцию и передаёт денежную сумму в копейках", async () => {
  const { fetch, repository } = setup();
  fetch.mockResolvedValueOnce(Response.json(row, { status: 201 }))
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(Response.json([{ ...row, amount_kopecks: 20_001 }]))
    .mockResolvedValueOnce(Response.json([{ id }]));

  await expect(repository.create(id, draft)).resolves.toEqual({ id, ...draft });
  await expect(repository.read(id)).resolves.toEqual({ id, ...draft });
  await expect(repository.update(id, { ...draft, amountKopecks: 20_001 }))
    .resolves.toEqual({ id, ...draft, amountKopecks: 20_001 });
  await expect(repository.delete(id)).resolves.toBe(true);

  const requests = fetch.mock.calls.map(([url, init]) => ({ url: new URL(url.toString()), init }));
  expect(requests.map(({ init }) => init?.method)).toEqual(["POST", "GET", "PATCH", "DELETE"]);
  expect(requests.slice(1).map(({ url }) => url.searchParams.get("id"))).toEqual(Array(3).fill(`eq.${id}`));
  expect(JSON.parse(String(requests[0].init?.body))).toEqual({
    id,
    account_id: row.account_id,
    category_id: row.category_id,
    amount_kopecks: 12_550,
    title: row.title,
    occurred_on: "2026-12-13",
    comment: "",
  });
  expect(JSON.parse(String(requests[2].init?.body))).not.toHaveProperty("id");
});

test("история запрашивается страницами в стабильном порядке", async () => {
  const { fetch, repository } = setup();
  fetch.mockResolvedValueOnce(Response.json([row]));

  await expect(repository.list(100)).resolves.toEqual([{ id, ...draft }]);
  const url = new URL(fetch.mock.calls[0][0].toString());
  expect(url.searchParams.get("offset")).toBe("100");
  expect(url.searchParams.get("limit")).toBe("100");
  expect(url.searchParams.get("order")).toBe("occurred_on.desc,created_at.desc,id.desc");
});

test("повтор создания принимает только совпадающую сохранённую запись", async () => {
  const { fetch, repository } = setup();
  const conflict = () => Response.json({ code: "23505" }, { status: 409 });
  fetch.mockResolvedValueOnce(conflict())
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(conflict())
    .mockResolvedValueOnce(Response.json([{ ...row, amount_kopecks: 1 }]))
    .mockResolvedValueOnce(conflict())
    .mockResolvedValueOnce(Response.json([]));

  await expect(repository.create(id, draft)).resolves.toEqual({ id, ...draft });
  await expect(repository.create(id, draft)).rejects.toThrow("Не удалось записать расход.");
  await expect(repository.create(id, draft)).rejects.toThrow("Не удалось записать расход.");
  expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "GET", "POST", "GET", "POST", "GET"]);
});

test("нулевой результат изменения отличается от ошибки запроса", async () => {
  const { fetch, repository } = setup();
  fetch.mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ message: "Internal database details" }, { status: 500 }));

  await expect(repository.update(id, draft)).resolves.toBeNull();
  await expect(repository.delete(id)).resolves.toBe(false);
  await expect(repository.delete(id)).rejects.toThrow(/^Не удалось удалить расход\.$/);
});

test("форма проверяет идентификаторы счетов и доступность категории по справочнику", async () => {
  const { fetch, repository } = setup();
  fetch.mockResolvedValueOnce(Response.json([
    { id: row.account_id, name: "Наличные", opening_balance_kopecks: 50_000 },
  ])).mockResolvedValueOnce(Response.json([
    { id: row.category_id, name: "Транспорт", is_active: false },
  ]));

  const catalog = await repository.readCatalog();
  const fields = {
    amount: "125,50",
    title: draft.title,
    account: row.account_id,
    category: row.category_id,
    date: "13.12.2026",
    comment: "",
  };
  const today = "2026-12-13";
  expect(validateStoredExpense(fields, today, catalog).errors).toHaveProperty("category");
  expect(validateStoredExpense(fields, today, catalog, row.category_id).expense).toEqual(draft);
  expect(validateStoredExpense({ ...fields, account: id }, today, catalog, row.category_id).errors).toHaveProperty("account");
});
