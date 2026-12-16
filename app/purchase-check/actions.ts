"use server";

import { evaluatePurchase, validatePurchase, type PurchaseCheckState } from "@/lib/purchase-check";
import { forecastPurchase, isBudgetDate, todayInMoscow, type BudgetSnapshot } from "@/lib/budget";
import { isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { readPurchaseBudget } from "@/lib/supabase/purchase-budget";
import type { AdviceState } from "@/lib/karman-advice";
import { buildAdviceContext, recoverContextAdvice, validateContextAdvice } from "@/lib/karman-advice-context";
import { isAdviceEnabled, requestContextAdvice } from "@/lib/ollama";

async function assessPurchase(form: FormData): Promise<{
  checked: PurchaseCheckState;
  context?: { snapshot: BudgetSnapshot; cost: number; date: string | null; forecast: ReturnType<typeof forecastPurchase> };
}> {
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
      const forecast = forecastPurchase(budget.snapshot, costKopecks, date);
      const { available, issue, current, safeDate, hasProjectionData, risk, limitRisk, safePrice, releaseAmount,
        movableSavingsPlan, incomplete, coverageEnd } = forecast;
      const context = { snapshot: budget.snapshot, cost: costKopecks, date, forecast };
      if (issue) return { checked: { kind: "forecast-blocked", issue }, context };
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
        context,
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
  const { checked, context } = await assessPurchase(form);
  if (!context || (checked.kind !== "forecast-blocked" && checked.kind !== "result")) {
    return { kind: "error" };
  }
  const updated = previous !== JSON.stringify(checked);
  try {
    const input = buildAdviceContext(checked, context.snapshot, context.cost, context.date, context.forecast);
    const response = await requestContextAdvice(input, true);
    if (response.kind === "success") {
      const advice = validateContextAdvice(response.value, input, checked);
      if (advice) return { kind: "success", checked, updated, advice };
      console.warn("[karman-advice] context_validation_failed");
      return { kind: "success", checked, updated, ...recoverContextAdvice(input, checked, response.value) };
    }
    if (response.kind === "legacy" || response.kind === "invalid-response" ||
        response.kind === "context-unsupported" || response.kind === "context-upstream") {
      console.warn("[karman-advice] context_recovery", response.kind);
      const selection = response.kind === "legacy" ? response.selection : undefined;
      return { kind: "success", checked, updated, ...recoverContextAdvice(input, checked, undefined, selection) };
    }
    console.warn("[karman-advice] context_request_failed", response.kind, "status" in response ? response.status : undefined);
    return { kind: response.kind, checked, updated };
  } catch {
    console.warn("[karman-advice] context_build_failed");
    return { kind: "error", checked, updated };
  }
}
