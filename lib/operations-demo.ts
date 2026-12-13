import type { ExpenseFields, ExpenseOperation } from "@/lib/operations";

export const expenseExample: ExpenseOperation = {
  id: "demo-groceries",
  type: "expense",
  currency: "RUB",
  title: "Супермаркет",
  amountKopecks: 60_000,
  accountId: "card",
  categoryId: "groceries",
  date: "2026-10-30",
  comment: "",
};

export const expenseExampleFields: ExpenseFields = {
  amount: "600",
  title: expenseExample.title,
  account: expenseExample.accountId,
  category: expenseExample.categoryId,
  date: expenseExample.date,
  comment: expenseExample.comment,
};
