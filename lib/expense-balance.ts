import type { ExpenseDraft, ExpenseOperation } from "./operations";

export type ExpenseBalanceError = "insufficient_budget_balance" | "insufficient_account_balance";

export const expenseBalanceMessages: Record<ExpenseBalanceError, string> = {
  insufficient_budget_balance: "Недостаточно средств в общем бюджете. Укажите меньшую сумму.",
  insufficient_account_balance: "Недостаточно средств на выбранном счёте. Выберите другой счёт или укажите меньшую сумму.",
};

export function isBalanceError(value: unknown): value is ExpenseBalanceError {
  return typeof value === "string" && Object.hasOwn(expenseBalanceMessages, value);
}

export function checkExpenseBalance(
  totalKopecks: number,
  accountKopecks: number,
  draft: ExpenseDraft<string, string>,
  previous?: ExpenseOperation<string, string> | null,
): ExpenseBalanceError | null {
  if (totalKopecks + (previous?.amountKopecks ?? 0) < draft.amountKopecks) return "insufficient_budget_balance";
  const credit = previous?.accountId === draft.accountId ? previous.amountKopecks : 0;
  return accountKopecks + credit < draft.amountKopecks ? "insufficient_account_balance" : null;
}
