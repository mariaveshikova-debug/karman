"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ExpenseFields } from "@/lib/operations";
import { checkExpenseBalance, isBalanceError } from "@/lib/expense-balance";
import { validateStoredExpense } from "@/lib/supabase/expense-repository";
import { requireBudgetRepository, requireExpenseRepository } from "@/lib/supabase/server";
import { isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { spendableBudget } from "@/lib/supabase/budget-repository";
import { summarizeBudget, sumKopecks } from "@/lib/budget";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function persistExpense(editId: string | null, id: string, fields: ExpenseFields) {
  const repository = await requireExpenseRepository();
  const budgetRepository = isBudgetPlanningEnabled() ? await requireBudgetRepository() : null;
  if (!uuid.test(id) || (editId && !uuid.test(editId))) return null;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });

  try {
    const [catalog, previous] = await Promise.all([
      repository.readCatalog(),
      editId ? repository.read(editId) : null,
    ]);
    if (editId && !previous) return null;
    const { expense } = validateStoredExpense(fields, today, catalog, previous?.categoryId);
    if (!expense) return null;

    // Let the repository reconcile a retried creation by its original ID.
    if (editId || !(await repository.read(id))) {
      const spendable = budgetRepository
        ? spendableBudget(await budgetRepository.readSnapshot())
        : await repository.readAccountBalances(catalog.accounts).then((balances) => ({
          balances, totalKopecks: Object.values(balances).reduce(sumKopecks, 0),
        }));
      const balanceError = checkExpenseBalance(spendable.totalKopecks, spendable.balances[expense.accountId] ?? 0, expense, previous);
      if (balanceError) return { balanceError };
    }

    const saved = editId ? await repository.update(editId, expense) : await repository.create(id, expense);
    if (!saved) return null;
    revalidateExpenseBudget();
    const available = budgetRepository
      ? summarizeBudget(await budgetRepository.readSnapshot()).available
      : (await repository.readBudget()).total_kopecks;
    return { expense: saved, available: available / 100 };
  } catch (error) {
    return error instanceof Error && isBalanceError(error.message) ? { balanceError: error.message } : null;
  }
}

export async function removeExpense(id: string) {
  const repository = await requireExpenseRepository();
  let removed = false;
  if (uuid.test(id)) {
    try {
      removed = await repository.delete(id);
    } catch {
      // Use the same feedback for missing records and failed requests.
    }
  }
  if (removed) {
    revalidateExpenseBudget();
    redirect("/history");
  }
  redirect("/history?operation=error");
}

function revalidateExpenseBudget() {
  for (const path of ["/", "/history", "/accounts", "/pockets", "/plans", "/plans/budgets", "/purchase-check"]) revalidatePath(path);
}
