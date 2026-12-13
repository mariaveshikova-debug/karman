import { expect, test } from "vitest";
import { expenseExampleFields } from "@/lib/operations-demo";
import { validateExpense } from "@/lib/operations";

const today = "2026-12-13";

test.each([
  ["1 234,56", 123_456],
  ["12.5", 1_250],
  ["0,01", 1],
])("сумма %s становится %d копейками", (amount, expected) => {
  const result = validateExpense({ ...expenseExampleFields, amount }, today);
  expect(result.expense?.amountKopecks).toBe(expected);
});

test("невалидные сумма, реквизиты и дата возвращают ошибки полей", () => {
  const result = validateExpense({
    amount: "0",
    title: " ",
    account: "unknown",
    category: "unknown",
    date: "2026-02-31",
    comment: "",
  }, today);
  expect(Object.keys(result.errors ?? {})).toEqual(["amount", "title", "account", "category", "date"]);
  expect(validateExpense({ ...expenseExampleFields, date: "2026-12-14" }, today).errors?.date).toBeTruthy();
});
