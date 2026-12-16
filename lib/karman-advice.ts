import { displayBudgetDate } from "@/lib/budget";
import { formatRubles } from "@/lib/my-pocket";
import type { PurchaseCheckState } from "@/lib/purchase-check";
import type { AdviceInput } from "@/lib/ollama-request.mjs";
export type { AdviceInput } from "@/lib/ollama-request.mjs";

export type AdviceSubject = Extract<PurchaseCheckState, { kind: "result" | "forecast-blocked" }>;

const explanations = {
  fits_now: "Свободных средств сейчас хватает на покупку.",
  exact_fit: "Покупка укладывается в бюджет, но свободного остатка после неё не будет.",
  plan_forecast: "К выбранному дню суммы хватит, если внесённые планы исполнятся.",
  later_plan: "Текущие планы показывают более поздний день, когда денег должно хватить.",
  no_covered_date: "Внесённых событий пока недостаточно, чтобы определить подходящую дату.",
  overdue_plans: "Просроченные события нужно уточнить, чтобы прогноз отражал бюджет.",
  account_deficit: "На одном из счетов по плану возникнет дефицит. Сначала проверьте его обязательства.",
  no_events: "До выбранного дня в прогнозе нет событий, поэтому он опирается на текущий бюджет.",
  future_obligations: "На покупку хватает, но после неё может не хватить денег на внесённые обязательства.",
  limit_pressure: "После покупки останется меньше свободных денег, чем запас до месячных лимитов. Это риск на случай будущих трат.",
  schedule_coverage: "Выбранная дата дальше горизонта одного из графиков. Проверьте планы перед покупкой.",
} as const;

type AdviceReason = keyof typeof explanations;
type AdviceOption = AdviceInput["options"][number];

export interface AdviceSelection {
  explanation: AdviceReason;
  orderedOptions: AdviceOption[];
}

export interface AdviceText {
  explanation: string;
  options: { text: string; href: string; explanation?: string; evidence?: string }[];
}

export type AdviceState = { kind: "initial" } | {
  kind: "error" | "timeout";
  checked?: AdviceSubject;
  updated?: boolean;
} | {
  kind: "success"; checked: AdviceSubject; updated: boolean; advice: AdviceText;
  source?: "mixed" | "calculation";
};

export function getAdviceInput(subject: AdviceSubject, hasSavings: boolean): AdviceInput {
  if (subject.kind === "forecast-blocked") {
    return {
      outcome: "blocked",
      reasons: [subject.issue.kind === "overdue" ? "overdue_plans" : subject.issue.kind === "account-deficit" ? "account_deficit" : "future_obligations"],
      options: ["review_plans", "recheck"],
    };
  }
  const { kind, planning, differenceKopecks, availableKopecks } = subject.result;
  if (kind === "affordable") {
    const reason = planning?.incomplete ? "overdue_plans" : planning?.date
      ? (planning.hasProjectionData ? "plan_forecast" : "no_events")
      : (differenceKopecks === 0 ? "exact_fit" : "fits_now");
    return { outcome: kind, reasons: [reason], options: planning?.date || planning?.incomplete ? ["review_plans", "recheck"] : ["recheck"] };
  }
  const options: AdviceOption[] = [];
  if (planning?.earliestDate) options.push("check_later");
  if ((kind !== "risk" || planning?.risk) && (planning?.safePrice ?? availableKopecks) > 0) options.push("lower_price");
  if (planning?.limitRisk) options.push("review_limits");
  if (kind !== "risk" || planning?.coverageEnd || !planning?.risk || "date" in planning.risk) options.push("review_plans");
  if ((planning?.releaseAmount ?? (hasSavings ? 1 : 0)) > 0) options.push("review_savings");
  if (planning?.movableSavingsPlan) options.push("move_savings_plan");
  options.push("recheck");
  const reason = kind === "risk"
    ? planning?.risk && "date" in planning.risk ? "future_obligations"
      : planning?.incomplete ? "overdue_plans" : planning?.coverageEnd ? "schedule_coverage" : "limit_pressure"
    : planning?.earliestDate ? "later_plan" : "no_covered_date";
  if (planning?.incomplete && !options.includes("review_plans")) options.unshift("review_plans");
  return { outcome: kind, reasons: [reason], options };
}

export function validateAdviceSelection(value: unknown, input: AdviceInput): AdviceSelection | null {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2
    || !("explanation" in value) || !("orderedOptions" in value)) return null;
  const { explanation, orderedOptions } = value;
  const reason = input.reasons.find((allowed) => explanation === allowed);
  if (!reason || !Array.isArray(orderedOptions) || orderedOptions.length < 1 || orderedOptions.length > 3) return null;
  if (new Set(orderedOptions).size !== orderedOptions.length) return null;
  const options = orderedOptions.map((option: unknown) => input.options.find((allowed) => option === allowed));
  if (options.some((option) => option === undefined)) return null;
  return { explanation: reason, orderedOptions: options.filter((option) => option !== undefined) };
}

export function renderAdvice(selection: AdviceSelection, subject: AdviceSubject): AdviceText {
  const result = subject.kind === "result" ? subject.result : null;
  const nextDate = result?.planning?.earliestDate;
  const release = result?.planning?.releaseAmount;
  const movablePlan = result?.planning?.movableSavingsPlan;
  const options = {
    buy_as_planned: { text: "Сверить итог проверки", href: "#purchase-result" },
    recheck: { text: "Проверить другую сумму или дату", href: "/purchase-check" },
    lower_price: { text: `Проверить вариант до ${formatRubles((result?.planning?.safePrice ?? result?.availableKopecks ?? 0) / 100)}`, href: "/purchase-check" },
    check_later: { text: nextDate ? `Открыть планы и сверить срок до ${displayBudgetDate(nextDate)}` : "Открыть планы", href: "/plans" },
    review_plans: { text: "Открыть планы и уточнить даты или суммы", href: "/plans" },
    review_savings: { text: release ? `Рассмотреть освобождение ${formatRubles(release / 100)} из накоплений` : "Посмотреть накопительные карманы", href: "/pockets" },
    review_limits: { text: "Проверить оставшиеся месячные лимиты", href: "/plans/budgets" },
    move_savings_plan: {
      text: movablePlan ? `Рассмотреть перенос пополнения на ${formatRubles(movablePlan.amount / 100)} от ${displayBudgetDate(movablePlan.date)}` : "Открыть планы",
      href: movablePlan ? "/plans?plan=" + movablePlan.id : "/plans",
    },
  };
  return { explanation: explanations[selection.explanation], options: selection.orderedOptions.map((option) => options[option]) };
}
