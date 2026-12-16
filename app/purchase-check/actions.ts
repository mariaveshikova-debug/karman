"use server";

import { evaluatePurchase, validatePurchase, type PurchaseCheckState } from "@/lib/purchase-check";
import { forecastPurchase, isBudgetDate, todayInMoscow } from "@/lib/budget";
import { isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { readPurchaseBudget } from "@/lib/supabase/purchase-budget";
import { getAdviceInput, renderAdvice, type AdviceState } from "@/lib/karman-advice";
import { isAdviceEnabled, requestOllamaAdvice } from "@/lib/ollama";

async function assessPurchase(form: FormData): Promise<{ checked: PurchaseCheckState; hasSavings?: boolean }> {
  const { title, costKopecks, errors } = validatePurchase(form);
  const rawDate = isBudgetPlanningEnabled() && form.get("timing") === "date" ? form.get("date") : null;
  const date = typeof rawDate === "string" && isBudgetDate(rawDate) ? rawDate : null;
  if (isBudgetPlanningEnabled() && form.get("timing") === "date" && (!date || date < todayInMoscow())) {
    errors.date = "Укажите дату не раньше сегодня.";
  }
  if (errors.title || errors.amount || errors.date) return { checked: { kind: "invalid", errors } };

  const budget = await readPurchaseBudget();
  if (budget.kind !== "ready") return { checked: { kind: budget.kind } };
  if ("snapshot" in budget && budget.snapshot) {
    if (date && date < budget.snapshot.today) return { checked: { kind: "invalid", errors: { date: "Укажите дату не раньше сегодня." } } };
    try {
      const { available, issue, current, safeDate, hasProjectionData, risk, limitRisk, safePrice, releaseAmount,
        movableSavingsPlan, incomplete, coverageEnd } = forecastPurchase(budget.snapshot, costKopecks, date);
      if (issue) return { checked: { kind: "forecast-blocked", issue } };
      const result = evaluatePurchase(title, costKopecks, available);
      if ((risk || incomplete || coverageEnd) && result.kind === "affordable") result.kind = "risk";
      return {
        checked: {
          kind: "result",
          result: { ...result, planning: {
            date, current, earliestDate: safeDate, hasProjectionData, risk, limitRisk, safePrice,
            releaseAmount, movableSavingsPlan, incomplete, coverageEnd,
          } },
        },
        hasSavings: budget.snapshot.pockets.some((pocket) => pocket.saved_kopecks > 0),
      };
    } catch {
      return { checked: { kind: "error" } };
    }
  }
  return { checked: { kind: "result", result: evaluatePurchase(title, costKopecks, budget.availableKopecks) } };
}

export async function checkPurchase(_previous: PurchaseCheckState, form: FormData): Promise<PurchaseCheckState> {
  return (await assessPurchase(form)).checked;
}

export async function getPurchaseAdvice(previous: string, _state: AdviceState, form: FormData): Promise<AdviceState> {
  if (!isAdviceEnabled() || !isBudgetPlanningEnabled()) return { kind: "error" };
  const { checked, hasSavings } = await assessPurchase(form);
  if (checked.kind !== "forecast-blocked" && (checked.kind !== "result" || !checked.result.planning)) {
    return { kind: "error" };
  }
  const updated = previous !== JSON.stringify(checked);
  const response = await requestOllamaAdvice(getAdviceInput(checked, Boolean(hasSavings)));
  if (response.kind !== "success") return { kind: response.kind, checked, updated };
  return { kind: "success", checked, updated, advice: renderAdvice(response.selection, checked) };
}
