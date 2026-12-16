import {
  displayBudgetDate, forecastPurchase, sumKopecks, summarizeBudget,
  type BudgetPlan, type BudgetSnapshot, type SavingsPocket,
} from "@/lib/budget";
import { buildAdviceContext } from "@/lib/karman-advice-context";
import type { AdviceSubject } from "@/lib/karman-advice";
import type { ContextAdviceInput } from "@/lib/ollama-request.mjs";
import { formatRubles } from "@/lib/my-pocket";

type Code = ContextAdviceInput["options"][number];
type Scenario = { code: Code; text: string; href: string; evidence: string };
export type Consultation = { input: ContextAdviceInput; scenarios: Scenario[]; reason: string };
type Forecast = ReturnType<typeof forecastPurchase>;
const money = (value: number) => formatRubles(value / 100);
const day = displayBudgetDate;
const total = (plans: BudgetPlan[]) => plans.reduce((sum, item) => sumKopecks(sum, item.amount_kopecks), 0);

function safe(f: Forecast, cost: number) {
  return f.available >= cost && !f.risk && !f.projectionIssue && !f.coverageEnd;
}

function goalDate(pocket: SavingsPocket, plans: BudgetPlan[], today: string, saved: number) {
  if (saved >= pocket.goal_kopecks) return today;
  for (const plan of plans) {
    saved = sumKopecks(saved, plan.amount_kopecks);
    if (saved >= pocket.goal_kopecks) return plan.due_on;
  }
}

function goalEffect(pocket: SavingsPocket, before: BudgetPlan[], after: BudgetPlan[], today: string, saved: number) {
  const original = goalDate(pocket, before, today, pocket.saved_kopecks);
  const revised = goalDate(pocket, after, today, saved);
  const explanation = revised && original
    ? revised === original ? `По графику цель по-прежнему достижима к ${day(revised)}.`
      : `По плану цель сдвинется с ${day(original)} на ${day(revised)}.`
    : original ? `Вместо ${day(original)} новую дату по взносам пока определить нельзя.`
      : "Для оценки срока цели пока не хватает запланированных взносов.";
  return { original, revised, explanation };
}

// Simulate only existing funds. Each allocation belongs to a specific account.
function release(snapshot: BudgetSnapshot, pocket: SavingsPocket, amount: number) {
  const shares = snapshot.allocations?.filter((item) => item.pocket_id === pocket.id)
    ?? [{ account_id: pocket.account_id, saved_kopecks: pocket.saved_kopecks }];
  let remaining = amount;
  const accounts = snapshot.accounts.map((account) => {
    const share = shares.find((item) => item.account_id === account.id);
    const used = Math.min(remaining, account.saved_kopecks, share?.saved_kopecks ?? 0);
    remaining -= used;
    return { ...account, saved_kopecks: account.saved_kopecks - used };
  });
  return remaining === 0 ? { ...snapshot, accounts } : null;
}

function explainObstacle(snapshot: BudgetSnapshot, f: Forecast, date: string | null, plans: BudgetPlan[]) {
  const issue = f.projectionIssue;
  if (issue?.kind === "overdue") {
    const missed = snapshot.plans.find((p) => p.status === "pending" && p.due_on < snapshot.today);
    return missed ? `Уточните, состоялось ли событие «${missed.title}» от ${day(missed.due_on)}. Пока оно просрочено, на прогноз нельзя опереться.` : "";
  }
  if (f.coverageEnd) return `График известен только до ${day(f.coverageEnd)}. Проверьте события после этой даты.`;
  if (issue?.kind === "account-deficit") return `Даже без покупки к ${day(issue.date)} не хватит денег на счёте «${issue.account}».`;
  if (issue) return `Уже внесённые планы приведут к дефициту к ${day(issue.date)} даже без покупки.`;
  if (f.risk && "date" in f.risk) {
    const risk = f.risk;
    const due = plans.filter((p) => p.due_on === risk.date && p.kind !== "income" && !p.reserve_now);
    return `Если купить по исходной цене, к ${day(risk.date)} на ${due.length === 1 ? "«" + due[0].title + "»" : "планы"} не хватит ${money(risk.shortfall)}.`;
  }
  if (f.limitRisk) return `На возможные расходы по лимитам стоит оставить ${money(f.limitRisk.limitHeadroom)}. Это запас, а не обязательный платёж.`;
  if (f.minimumDate && f.minimum < f.available && f.gap > 0) {
    const due = plans.filter((p) => p.due_on === f.minimumDate && p.kind !== "income" && !p.reserve_now);
    return `Помимо нехватки на покупку, к ${day(f.minimumDate)} нужно оставить ${money(f.available - f.minimum)}${due.length === 1 ? " с учётом плана «" + due[0].title + "»" : " на внесённые планы"}.`;
  }
  if (date && !f.hasProjectionData) return "До выбранного дня нет событий. Ориентиром служит только текущий остаток.";
  return "";
}

export function prepareConsultation(
  subject: AdviceSubject, snapshot: BudgetSnapshot, cost: number, date: string | null, f: Forecast,
): Consultation {
  const base = buildAdviceContext(subject, snapshot, cost, date, f);
  const facts = { ...base.facts };
  const scenarios: Scenario[] = [];
  const plans = snapshot.plans.filter((p) => p.status === "pending" && p.due_on >= snapshot.today)
    .sort((a, b) => a.due_on.localeCompare(b.due_on));
  const balance = summarizeBudget(snapshot);
  const overdue = snapshot.plans.find((p) => p.status === "pending" && p.due_on < snapshot.today);
  const upcoming = plans.filter((p) => p.due_on <= String(facts.horizon));
  const regular = upcoming.filter((p) => p.kind === "expense" && p.schedule_id);
  const savings = plans.filter((p) => p.kind === "savings");
  const payment = plans.find((p) => p.kind === "expense" && !p.reserve_now);
  const affordable = safe(f, cost);
  const incomeThrough = (affordable ? date : f.safeDate ?? date) ?? snapshot.today;
  const relevantIncome = plans.filter((p) => p.kind === "income" && p.due_on <= incomeThrough);
  const reason = explainObstacle(snapshot, f, date, plans);
  Object.assign(facts, {
    today: snapshot.today, balance: balance.balance, reserved_now: balance.reserved,
    recurring_payments: total(regular), limit_headroom: f.limitHeadroom,
  });
  if (regular[0]) Object.assign(facts, { upcoming_regular_amount: regular[0].amount_kopecks, upcoming_regular_date: regular[0].due_on });
  if (savings[0]) Object.assign(facts, { upcoming_savings_amount: savings[0].amount_kopecks, upcoming_savings_date: savings[0].due_on });
  if (payment) Object.assign(facts, { next_unreserved_amount: payment.amount_kopecks, next_unreserved_date: payment.due_on });
  // v1 could offer a partial release or a transfer without checking the resulting budget.
  for (const key of ["release_amount", "release_remaining_gap", "moved_amount", "moved_due_date"] as const) delete facts[key];

  const blocked = f.projectionIssue || f.coverageEnd || subject.kind === "forecast-blocked";
  if (blocked) {
    if (overdue) {
      facts.overdue_date = overdue.due_on;
      const key = overdue.kind === "income" ? "overdue_income" : overdue.kind === "expense" ? "overdue_payment" : "overdue_savings";
      facts[key] = overdue.amount_kopecks;
    }
    if (f.projectionIssue && "date" in f.projectionIssue) facts.risk_date = f.projectionIssue.date;
    for (const key of ["later_date", "later_remainder", "lower_price", "lower_remainder"] as const) delete facts[key];
  } else {
    facts.minimum_after = sumKopecks(f.minimum, -cost);
    if (f.minimumDate && f.minimum < f.available) facts.low_date = f.minimumDate;
    facts.protected_gap = f.gap;
    if (affordable) {
      const depends = date && relevantIncome.length > 0;
      const lead = depends ? `Если поступит ${money(total(relevantIncome))} по плану, ` : "";
      const remaining = f.minimum - cost;
      scenarios.push({ code: "buy_as_planned", text: "Сверить итог проверки", href: "#purchase-result",
        evidence: lead + (lead ? "после" : "После") + ` покупки${date ? " к " + day(date) : ""} останется ${money(f.available - cost)}. `
          + (remaining === 0 ? "Свободного запаса на непредвиденные траты не будет."
            : f.minimum < f.available ? `После внесённых планов запас не опустится ниже ${money(remaining)}.`
              : "Снижать накопления или менять планы не потребуется.") });
    }
    if (!affordable && f.safeDate && typeof facts.later_remainder === "number") {
      const later = f.safeDate;
      const through = plans.filter((p) => p.due_on <= later);
      const contributions = total(through.filter((p) => p.kind === "savings"));
      const expenses = total(through.filter((p) => p.kind === "expense" && !p.reserve_now));
      const income = total(relevantIncome);
      Object.assign(facts, { until_income: income, until_unreserved: expenses, until_contributions: contributions });
      const lead = income ? `Если к ${day(later)} поступит ${money(income)}${relevantIncome.length === 1 ? " («" + relevantIncome[0].title + "»)" : ""}, `
        : `По внесённым планам к ${day(later)} `;
      scenarios.push({ code: "check_later", text: "Сверить планы", href: "/plans",
        evidence: lead + `после покупки останется ${money(facts.later_remainder)}.`
          + (contributions ? ` Взносы в карманы на ${money(contributions)} учтены.` : "")
          + (balance.reserved ? " Резерв на платежи останется защищён." : "") });
    } else {
      delete facts.later_date;
      delete facts.later_remainder;
    }
    if (typeof facts.lower_price === "number" && typeof facts.lower_remainder === "number") {
      facts.price_cut = cost - facts.lower_price;
      facts.lower_minimum = f.minimum - facts.lower_price;
      scenarios.push({ code: "lower_price", text: "Проверить другую цену", href: "/purchase-check",
        evidence: `Предел цены${date ? " к " + day(date) : " сейчас"} — ${money(facts.lower_price)}. Нужно сэкономить ${money(facts.price_cut)}. `
          + (facts.lower_remainder ? `Сразу после покупки останется ${money(facts.lower_remainder)}. ` : "")
          + (facts.lower_minimum ? `С учётом планов останется не меньше ${money(facts.lower_minimum)}.` : "Дополнительного запаса не останется.") });
    }
    if (f.limitRisk) scenarios.push({ code: "review_limits", text: "Проверить оставшиеся месячные лимиты", href: "/plans/budgets",
      evidence: `При исходной цене останется ${money(f.available - cost)}. Сверьте, хватит ли этого на обычные траты до конца месяца.` });
    if (f.gap > 0) {
      const cut = Math.max(f.gap, sumKopecks(cost - f.available, f.limitHeadroom));
      for (const item of savings) {
        if (item.schedule_id || item.amount_kopecks < cut || item.due_on > (f.minimumDate ?? date ?? snapshot.today)) continue;
        const pocket = snapshot.pockets.find((p) => p.id === item.pocket_id);
        if (!pocket) continue;
        const reduced = item.amount_kopecks - cut;
        const adjusted = snapshot.plans.flatMap((p) => p !== item ? [p] : reduced ? [{ ...p, amount_kopecks: reduced }] : []);
        const revised = forecastPurchase({ ...snapshot, plans: adjusted }, cost, date);
        if (!safe(revised, cost)) continue;
        const before = savings.filter((p) => p.pocket_id === pocket.id);
        const after = adjusted.filter((p) => p.status === "pending" && p.kind === "savings" && p.pocket_id === pocket.id)
          .sort((a, b) => a.due_on.localeCompare(b.due_on));
        const goal = goalEffect(pocket, before, after, snapshot.today, pocket.saved_kopecks);
        Object.assign(facts, { moved_amount: item.amount_kopecks, moved_due_date: item.due_on, contribution_cut: cut,
          contribution_after: reduced, contribution_remainder: revised.available - cost, contribution_goal: pocket.goal_kopecks,
          contribution_saved: pocket.saved_kopecks });
        if (goal.original) facts.contribution_goal_before = goal.original;
        if (goal.revised) facts.contribution_goal_after = goal.revised;
        scenarios.push({ code: "move_savings_plan", text: "Посмотреть взнос", href: "/plans?plan=" + encodeURIComponent(item.id),
          evidence: `Взнос «${item.title}» от ${day(item.due_on)} можно ${reduced ? "сократить на " + money(cut) + ", до " + money(reduced) : "пропустить и сохранить " + money(cut)}. `
            + (revised.minimum === cost ? "Запаса на непредвиденные траты не останется." : `Останется минимум ${money(revised.minimum - cost)}.`)
            + ` В карман «${pocket.title}» поступит меньше. ${goal.explanation}` });
        break;
      }
      // Prefer the smallest relative loss of progress and never assume a priority from the title.
      const pockets = snapshot.pockets.filter((p) => p.saved_kopecks >= cut).sort((a, b) => b.goal_kopecks - a.goal_kopecks);
      for (const pocket of pockets) {
        const adjusted = release(snapshot, pocket, cut);
        if (!adjusted) continue;
        const revised = forecastPurchase(adjusted, cost, date);
        if (!safe(revised, cost)) continue;
        const pending = savings.filter((p) => p.pocket_id === pocket.id);
        const saved = pocket.saved_kopecks - cut;
        const goal = goalEffect(pocket, pending, pending, snapshot.today, saved);
        Object.assign(facts, { release_amount: cut, release_saved: pocket.saved_kopecks, release_after: saved,
          release_goal: pocket.goal_kopecks, release_remainder: revised.available - cost, release_planned: total(pending) });
        if (goal.original) facts.release_goal_before = goal.original;
        if (goal.revised) facts.release_goal_after = goal.revised;
        scenarios.push({ code: "review_savings", text: "Посмотреть карман", href: "/pockets/" + encodeURIComponent(pocket.id),
          evidence: `Можно высвободить ${money(cut)} из кармана «${pocket.title}». На цель в ${money(pocket.goal_kopecks)} останется ${money(saved)} вместо ${money(pocket.saved_kopecks)}. ${goal.explanation}` });
        break;
      }
    }
  }
  if (!scenarios.length) scenarios.push({ code: "review_plans", text: "Уточнить планы", href: "/plans",
    evidence: blocked ? reason : "Безопасной цены или даты по внесённым данным нет. Дождитесь подтверждённого поступления и проверьте покупку заново." });
  const input: ContextAdviceInput = { ...base, version: "context-v2", facts, options: scenarios.map((item) => item.code) };
  return { input, scenarios, reason: blocked ? "" : reason };
}
