import { unstable_rethrow } from "next/navigation";
import { calculateAvailableKopecks } from "@/lib/my-pocket";
import { summarizeBudget } from "@/lib/budget";
import { isBudgetPlanningEnabled } from "./config";
import { requireBudgetRepository, requireExpenseRepository } from "@/lib/supabase/server";

export async function readPurchaseBudget() {
  try {
    if (isBudgetPlanningEnabled()) {
      const repository = await requireBudgetRepository();
      const snapshot = await repository.readSnapshot();
      if (!snapshot.accounts.length) return { kind: "empty" } as const;
      return { kind: "ready", availableKopecks: summarizeBudget(snapshot).available, snapshot } as const;
    }
    const repository = await requireExpenseRepository();
    const budget = await repository.readBudget();
    if (!budget.has_accounts) return { kind: "empty" } as const;
    return { kind: "ready", availableKopecks: calculateAvailableKopecks(budget.total_kopecks) } as const;
  } catch (error) {
    unstable_rethrow(error);
    return { kind: "error" } as const;
  }
}
