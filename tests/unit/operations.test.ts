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
    date: "31.02.2026",
    comment: "",
  }, today);
  expect(Object.keys(result.errors ?? {})).toEqual(["amount", "title", "account", "category", "date"]);
  expect(validateExpense({ ...expenseExampleFields, date: "14.12.2026" }, today).errors?.date).toBeTruthy();
});

test("дата в формате ДД.ММ.ГГГГ сохраняется в ISO и проверяется по календарю", () => {
  expect(validateExpense({ ...expenseExampleFields, date: "29.02.2024" }, today).expense?.date).toBe("2024-02-29");
  expect(validateExpense({ ...expenseExampleFields, date: "29.02.2026" }, today).errors?.date).toBeTruthy();
  expect(validateExpense({ ...expenseExampleFields, date: "2026-12-13" }, today).errors?.date).toBeTruthy();
});
