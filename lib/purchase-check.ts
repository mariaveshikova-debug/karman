import { parseRublesToKopecks } from "@/lib/money";
import type { ForecastIssue, PurchaseRisk } from "@/lib/budget";

export type PurchaseField = "title" | "amount" | "date";
export type PurchaseErrors = Partial<Record<PurchaseField, string>>;

export interface PurchaseResult {
  kind: "affordable" | "risk" | "shortfall";
  title: string;
  availableKopecks: number;
  costKopecks: number;
  differenceKopecks: number;
  planning?: {
    date: string | null; earliestDate: string | null; current: number; hasProjectionData: boolean;
    risk?: PurchaseRisk | null; limitRisk?: { limitHeadroom: number; month: string } | null; incomplete?: boolean; coverageEnd?: string | null;
    safePrice?: number; releaseAmount?: number; movableSavingsPlan?: { id: string; amount: number; date: string } | null;
  };
}

export type PurchaseCheckState =
  | { kind: "initial" | "error" | "empty" }
  | { kind: "invalid"; errors: PurchaseErrors }
  | { kind: "forecast-blocked"; issue: ForecastIssue }
  | { kind: "result"; result: PurchaseResult };

export function validatePurchase(form: FormData) {
  const rawTitle = form.get("title");
  const rawAmount = form.get("amount");
  const title = typeof rawTitle === "string" ? rawTitle.trim() : "";
  const costKopecks = typeof rawAmount === "string" ? parseRublesToKopecks(rawAmount) : 0;
  const errors: PurchaseErrors = {};

  if (!title) errors.title = "Укажите название покупки.";
  else if (title.length > 80) errors.title = "Сократите название покупки.";
  if (!costKopecks) errors.amount = "Введите корректную сумму больше нуля.";

  return { title, costKopecks, errors };
}

export function evaluatePurchase(title: string, costKopecks: number, availableKopecks: number): PurchaseResult {
  const remainingKopecks = availableKopecks - costKopecks;
  return {
    kind: remainingKopecks >= 0 ? "affordable" : "shortfall",
    title,
    availableKopecks,
    costKopecks,
    differenceKopecks: Math.abs(remainingKopecks),
  };
}
