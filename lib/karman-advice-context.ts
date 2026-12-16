import { displayBudgetDate, forecastPurchase, sumKopecks, summarizeBudget, type BudgetSnapshot } from "@/lib/budget";
import { getAdviceInput, renderAdvice, type AdviceSelection, type AdviceSubject, type AdviceText } from "@/lib/karman-advice";
import { formatRubles } from "@/lib/my-pocket";
import { adviceFactKinds, optionFacts, type AdviceFact, type ContextAdviceInput } from "@/lib/ollama-request.mjs";

type AdviceOption = ContextAdviceInput["options"][number];
type Facts = ContextAdviceInput["facts"];

function sum(values: number[]) {
  return values.reduce(sumKopecks, 0);
}

export function buildAdviceContext(
  subject: AdviceSubject, snapshot: BudgetSnapshot, cost: number, date: string | null,
  forecast: ReturnType<typeof forecastPurchase>,
): ContextAdviceInput {
  const budget = summarizeBudget(snapshot);
  const input = getAdviceInput(subject, budget.saved > 0);
  const monthEnd = new Date(snapshot.today + "T00:00:00Z");
  monthEnd.setUTCDate(monthEnd.getUTCDate() + 30);
  const comparisonDate = forecast.safeDate;
  const riskDate = forecast.risk && "date" in forecast.risk ? forecast.risk.date
    : subject.kind === "forecast-blocked" && subject.issue.kind !== "overdue" ? subject.issue.date : null;
  const horizon = [monthEnd.toISOString().slice(0, 10), date, comparisonDate, riskDate]
    .reduce<string>((latest, day) => (day && day > latest ? day : latest), snapshot.today);
  const plans = snapshot.plans.filter((plan) => plan.status === "pending" && plan.due_on >= snapshot.today && plan.due_on <= horizon)
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
  const income = plans.filter((plan) => plan.kind === "income");
  const payments = plans.filter((plan) => plan.kind === "expense");
  const nextIncome = income[0];
  const nextPayment = payments[0];
  const limits = snapshot.limits ?? [];
  const facts: Facts = {
    free_now: budget.available, purchase_cost: cost, purchase_date: date ?? snapshot.today, horizon,
    expected_income: sum(income.map((plan) => plan.amount_kopecks)),
    planned_payments: sum(payments.map((plan) => plan.amount_kopecks)),
    reserved_payments: sum(payments.filter((plan) => plan.reserve_now).map((plan) => plan.amount_kopecks)),
    savings_total: budget.saved,
    planned_savings: sum(plans.filter((plan) => plan.kind === "savings").map((plan) => plan.amount_kopecks)),
  };
  if (nextIncome) Object.assign(facts, { next_income_date: nextIncome.due_on, next_income_amount: nextIncome.amount_kopecks });
  if (nextPayment) Object.assign(facts, { next_payment_date: nextPayment.due_on, next_payment_amount: nextPayment.amount_kopecks });
  if (limits.length) Object.assign(facts, {
    budget_month: snapshot.today.slice(0, 7) + "-01",
    budget_limit: sum(limits.map((limit) => limit.limit_kopecks)),
    budget_spent: sum(limits.map((limit) => limit.spent_kopecks)),
    budget_remaining: sum(limits.map((limit) => Math.max(0, sumKopecks(limit.limit_kopecks, -limit.spent_kopecks)))),
  });
  if (forecast.limitRisk) facts.limit_headroom = forecast.limitRisk.limitHeadroom;
  if (forecast.coverageEnd) facts.coverage_end = forecast.coverageEnd;
  if (riskDate) facts.risk_date = riskDate;
  if (forecast.risk && "shortfall" in forecast.risk) facts.risk_shortfall = forecast.risk.shortfall;

  if (subject.kind === "result") {
    const result = subject.result;
    facts.available_on_date = result.availableKopecks;
    if (result.kind === "shortfall") facts.shortfall = result.differenceKopecks;
    else facts.purchase_remainder = result.differenceKopecks;
    if (result.kind === "affordable") input.options.unshift("buy_as_planned");
    const completeForecast = !forecast.incomplete && !forecast.coverageEnd && !forecast.issue;
    if (completeForecast && forecast.safePrice > 0 && forecast.safePrice < cost) {
      const cheaper = forecastPurchase(snapshot, forecast.safePrice, date);
      if (!cheaper.issue && !cheaper.risk && !cheaper.coverageEnd) {
        facts.lower_price = forecast.safePrice;
        facts.lower_remainder = sumKopecks(cheaper.available, -forecast.safePrice);
      }
    }
    if (comparisonDate && completeForecast) {
      const later = forecastPurchase(snapshot, cost, comparisonDate);
      if (!later.issue && !later.risk && !later.coverageEnd && later.available >= cost) {
        facts.later_date = comparisonDate;
        facts.later_remainder = sumKopecks(later.available, -cost);
        if (!input.options.includes("check_later")) input.options.splice(input.options.indexOf("recheck"), 0, "check_later");
      }
    }
    if (forecast.releaseAmount && completeForecast) {
      facts.release_amount = forecast.releaseAmount;
      facts.release_remaining_gap = sumKopecks(forecast.gap, -forecast.releaseAmount);
    }
    if (forecast.movableSavingsPlan && completeForecast) {
      facts.moved_amount = forecast.movableSavingsPlan.amount;
      facts.moved_due_date = forecast.movableSavingsPlan.date;
    }
  }
  const requiredByOption: Partial<Record<AdviceOption, AdviceFact>> = {
    lower_price: "lower_price", check_later: "later_date", review_savings: "release_amount", move_savings_plan: "moved_amount",
  };
  const options = input.options.filter((option) => {
    const required = requiredByOption[option];
    return !required || Object.hasOwn(facts, required);
  });
  return { ...input, version: "context-v1", facts, options };
}

function groundedText(raw: unknown, facts: Facts, allowed: readonly AdviceFact[], required: AdviceFact[], max: number) {
  if (typeof raw !== "string" || raw.trim().length < 12 || raw.length > max) return null;
  const marker = /\{\{\s*([a-z_]+)\s*\}\}/g;
  const refs = new Set<AdviceFact>();
  const text = raw.replace(marker, (original, key: AdviceFact) => {
    if (!allowed.includes(key) || !Object.hasOwn(facts, key)) return original;
    refs.add(key);
    return "";
  });
  // Quantities, dates and links are supplied by the app. Model prose remains plain text.
  if (/[\p{N}\p{Sc}a-z<>%{}\[\]@]/iu.test(text) ||
      /(?:гарантирован|точно поступ|уже (?:записал|оплатил|отложил|перев[её]л)|(?:рубл|копе|процент)|(?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)|(?<!\p{L})(?:январ|феврал|марта|апрел|мая|июн[ья]|июл[ья]|август|сентябр|октябр|ноябр|декабр))/iu.test(text) ||
      /(?:один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|сто|тысяч\p{L}*)\s+(?:день|дня|дней|недел\p{L}*|месяц\p{L}*|год\p{L}*|лет)(?!\p{L})/iu.test(text) ||
      required.some((key) => !refs.has(key))) return null;
  if (allowed.length && !refs.size) return null;
  return raw.trim().replace(marker, (_original, key: AdviceFact) => displayFact(facts[key]));
}

function displayFact(value: string | number | undefined) {
  if (typeof value === "number") return formatRubles(value / 100);
  return typeof value === "string" ? displayBudgetDate(value) : "";
}

function readGroundedParts(value: unknown, input: ContextAdviceInput) {
  const parts = new Map<AdviceOption, string>();
  if (!value || typeof value !== "object" || Object.keys(value).length !== 2 ||
    !("recommendation" in value) || !("options" in value) || !Array.isArray(value.options)) {
    return { explanation: null, parts, entries: 0 };
  }
  const required: AdviceFact[] = ["purchase_cost", "free_now"];
  if (input.outcome === "shortfall") required.push("shortfall");
  if (input.outcome === "risk" && input.facts.risk_date) required.push("risk_date");
  if (input.outcome === "risk" && !input.facts.risk_date && input.facts.limit_headroom) required.push("limit_headroom");
  const explanation = groundedText(value.recommendation, input.facts, Object.keys(input.facts) as AdviceFact[], required, 600);
  for (const candidate of value.options as unknown[]) {
    if (!candidate || typeof candidate !== "object" || Object.keys(candidate).length !== 2 ||
      !("option" in candidate) || !("explanation" in candidate)) continue;
    const option = input.options.find((item) => item === candidate.option);
    if (!option || parts.has(option)) continue;
    const allowed = optionFacts[option].filter((fact) => Object.hasOwn(input.facts, fact));
    const primary = option === "check_later" ? "later_date" : option === "review_savings" ? "release_amount"
      : option === "lower_price" ? "lower_price" : option === "move_savings_plan" ? "moved_amount" : null;
    const rationale = groundedText(candidate.explanation, input.facts, allowed, primary ? [primary] : [], 360);
    if (rationale) parts.set(option, rationale);
  }
  return { explanation, parts, entries: value.options.length };
}

export function validateContextAdvice(value: unknown, input: ContextAdviceInput, subject: AdviceSubject): AdviceText | null {
  const { explanation, parts, entries } = readGroundedParts(value, input);
  if (!explanation || entries !== Math.min(input.options.length, 2) || parts.size !== entries) return null;
  const orderedOptions = [...parts.keys()];
  const links = renderAdvice({ explanation: input.reasons[0], orderedOptions }, subject).options;
  return { explanation, options: links.map((link, index) => ({ ...link, explanation: parts.get(orderedOptions[index]) })) };
}

export function recoverContextAdvice(
  input: ContextAdviceInput, subject: AdviceSubject, value?: unknown, selection?: AdviceSelection,
) {
  const { explanation, parts } = readGroundedParts(value, input);
  const ordered = [...new Set([...(selection?.orderedOptions ?? []), ...parts.keys(), ...input.options])]
    .filter((option) => input.options.includes(option)).slice(0, 2);
  const calculated = renderAdvice({ explanation: input.reasons[0], orderedOptions: ordered }, subject);
  const { facts } = input;
  const amount = (key: AdviceFact) => displayFact(facts[key]);
  const knownConsequences: Partial<Record<AdviceOption, string>> = {
    buy_as_planned: "После покупки останется " + amount("purchase_remainder") + ".",
    lower_price: "При такой цене расчётный остаток составит " + amount("lower_remainder") + ".",
    check_later: "Если планы исполнятся, расчётный остаток после покупки — " + amount("later_remainder") + ".",
    review_savings: facts.release_remaining_gap === 0 ? "По расчёту перенос этой суммы из кармана покроет нехватку."
      : "После высвобождения средств по расчёту всё ещё не хватит " + amount("release_remaining_gap") + ".",
    review_limits: "Запас по месячным лимитам — " + amount("limit_headroom") + ".",
  };
  const balances = "Свободно сейчас " + amount("free_now") + ". Покупка стоит " + amount("purchase_cost") + ".";
  const shortfall = facts.shortfall !== undefined ? " По расчёту не хватает " + amount("shortfall") + "." : "";
  const source = selection ? "legacy" : explanation || ordered.some((option) => parts.has(option)) ? "mixed" : "calculation";
  return {
    source,
    advice: {
      explanation: explanation ?? (balances + shortfall + " " + calculated.explanation),
      options: calculated.options.map((link, i) => ({
        ...link, explanation: parts.get(ordered[i]) ?? knownConsequences[ordered[i]],
      })),
    },
  } as const;
}
