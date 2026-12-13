"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ExpenseFields } from "@/lib/operations";
import { checkExpenseBalance, isBalanceError } from "@/lib/expense-balance";
import { validateStoredExpense } from "@/lib/supabase/expense-repository";
import { requireExpenseRepository } from "@/lib/supabase/server";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function persistExpense(editId: string | null, id: string, fields: ExpenseFields) {
  const repository = await requireExpenseRepository();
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
      const balances = await repository.readAccountBalances(catalog.accounts);
      const total = Object.values(balances).reduce((sum, balance) => sum + balance, 0);
      const balanceError = checkExpenseBalance(total, balances[expense.accountId], expense, previous);
      if (balanceError) return { balanceError };
    }

    const saved = editId ? await repository.update(editId, expense) : await repository.create(id, expense);
    if (!saved) return null;
    revalidatePath("/");
    revalidatePath("/history");
    const budget = await repository.readBudget();
    return { expense: saved, available: budget.total_kopecks / 100 };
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
    revalidatePath("/");
    revalidatePath("/history");
    redirect("/history");
  }
  redirect("/history?operation=error");
}
