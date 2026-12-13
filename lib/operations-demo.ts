import { formatExpenseDate, type ExpenseFields, type ExpenseOperation } from "@/lib/operations";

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
  date: formatExpenseDate(expenseExample.date),
  comment: expenseExample.comment,
};

// These expenses are already accounted for in the initial demo budget.
export const historyExamples: readonly ExpenseOperation[] = [
  { ...expenseExample, id: "history-groceries", amountKopecks: 125_000 },
  { ...expenseExample, id: "history-transport", title: "Транспорт", categoryId: "transport", accountId: "cash", amountKopecks: 70_000, date: "2026-10-28" },
  { ...expenseExample, id: "history-food", title: "Продукты", amountKopecks: 155_000, date: "2026-10-27" },
];
