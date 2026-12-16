export type PlanKind = "income" | "expense" | "savings";
export type PlanStatus = "pending" | "completed" | "cancelled";

export const planKindLabels: Record<PlanKind, string> = {
  income: "Поступление",
  expense: "Расход",
  savings: "Пополнение кармана",
};

export interface BudgetAccount {
  id: string;
  name: string;
  balance_kopecks: number;
  saved_kopecks: number;
  reserved_kopecks: number;
}

export interface SavingsPocket {
  id: string;
  account_id: string;
  title: string;
  goal_kopecks: number;
  saved_kopecks: number;
}

export interface BudgetPlan {
  id: string;
  account_id: string | null;
  pocket_id: string | null;
  category_id: string | null;
  kind: PlanKind;
  title: string;
  amount_kopecks: number;
  due_on: string;
  reserve_now: boolean;
  status: PlanStatus;
  completed_on: string | null;
  schedule_id?: string | null;
  actual_kopecks?: number | null;
}

export interface BudgetSchedule {
  id: string;
  kind: PlanKind;
  pocket_id: string | null;
  title: string;
  amount_kopecks: number;
  cadence: "weekly" | "monthly";
  starts_on: string;
  second_day: number | null;
}

export function visiblePlanGroups(plans: BudgetPlan[], today: string, selectedId?: string) {
  const horizon = new Date(today + "T00:00:00Z");
  horizon.setUTCDate(horizon.getUTCDate() + 30);
  const through = horizon.toISOString().slice(0, 10);
  const schedules = new Set<string>();
  const upcoming: BudgetPlan[] = [];
  const later: BudgetPlan[] = [];
  for (const plan of [...plans].sort((a, b) => a.due_on.localeCompare(b.due_on) || a.id.localeCompare(b.id))) {
    if (plan.schedule_id) {
      if (plan.status !== "pending" || schedules.has(plan.schedule_id)) {
        if (plan.id === selectedId) upcoming.push(plan);
        continue;
      }
      schedules.add(plan.schedule_id);
    } else if (plan.status === "pending" && plan.due_on > through && plan.id !== selectedId) {
      later.push(plan);
      continue;
    }
    upcoming.push(plan);
  }
  return { upcoming, later };
}

export interface CategoryLimit {
  id: string;
  category_id: string;
  category: string;
  limit_kopecks: number;
  spent_kopecks: number;
}

export function categoryLimitUsage(limit: CategoryLimit) {
  const remaining = sumKopecks(limit.limit_kopecks, -limit.spent_kopecks);
  return { remaining, status: remaining < 0 ? "exceeded" : limit.spent_kopecks * 5 >= limit.limit_kopecks * 4 ? "near" : "within" } as const;
}

export interface BudgetSnapshot {
  today: string;
  accounts: BudgetAccount[];
  pockets: SavingsPocket[];
  plans: BudgetPlan[];
  allocations?: { account_id: string; pocket_id: string; saved_kopecks: number }[];
  schedules?: BudgetSchedule[];
  limits?: CategoryLimit[];
}

export function sumKopecks(left: number, right: number) {
  const sum = left + right;
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right) || !Number.isSafeInteger(sum)) {
    throw new RangeError("Сумма выходит за пределы расчёта.");
  }
  return sum;
}

export function accountAvailable(account: BudgetAccount) {
  return sumKopecks(sumKopecks(account.balance_kopecks, -account.saved_kopecks), -account.reserved_kopecks);
}

export function summarizeBudget(snapshot: BudgetSnapshot) {
  const totals = { balance: 0, saved: 0, reserved: 0, available: 0, plannedExpenses: 0 };
  for (const account of snapshot.accounts) {
    totals.balance = sumKopecks(totals.balance, account.balance_kopecks);
    totals.saved = sumKopecks(totals.saved, account.saved_kopecks);
    totals.reserved = sumKopecks(totals.reserved, account.reserved_kopecks);
    totals.available = sumKopecks(totals.available, accountAvailable(account));
  }
  for (const plan of snapshot.plans) {
    if (plan.status === "pending" && plan.kind === "expense") {
      totals.plannedExpenses = sumKopecks(totals.plannedExpenses, plan.amount_kopecks);
    }
  }
  return totals;
}

export function isBudgetDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !value.startsWith("0000") && new Date(value).toJSON()?.slice(0, 10) === value;
}

export function todayInMoscow() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
}

export function displayBudgetDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

export type ForecastIssue = { kind: "overdue" } | { kind: "account-deficit"; date: string; account: string }
  | { kind: "budget-deficit"; date: string };

export type PurchaseRisk = { date: string; shortfall: number; issue?: ForecastIssue } | {
  limitHeadroom: number; month: string;
};

export function forecastPurchase(snapshot: BudgetSnapshot, costKopecks: number, date: string | null) {
  const current = summarizeBudget(snapshot).available;
  const pending = snapshot.plans.filter((plan) => plan.status === "pending");
  const overdue = pending.some((plan) => plan.due_on < snapshot.today);
  const days = new Map<string, BudgetPlan[]>();
  for (const plan of pending) {
    if (plan.due_on < snapshot.today) continue;
    const day = days.get(plan.due_on) ?? [];
    day.push(plan);
    days.set(plan.due_on, day);
  }

  const accounts = new Map(snapshot.accounts.map((account) => [account.id, { ...account }]));
  let available = current;
  let flexible = 0;
  let issue: ForecastIssue | null = overdue ? { kind: "overdue" } : null;
  let selected: { available: number; issue: ForecastIssue | null } = { available: current, issue: date ? issue : null };
  let earliestDate: string | null = null;
  const following: { date: string; available: number; issue: ForecastIssue | null }[] = [];
  for (const day of Array.from(days.keys()).sort()) {
    if (issue) break;
    for (const plan of days.get(day) ?? []) {
      if (!plan.account_id) {
        flexible = sumKopecks(flexible, plan.kind === "income" ? plan.amount_kopecks : -plan.amount_kopecks);
        continue;
      }
      const account = accounts.get(plan.account_id);
      if (!account) throw new Error("У плана нет счёта.");
      if (plan.kind === "savings") {
        account.saved_kopecks = sumKopecks(account.saved_kopecks, plan.amount_kopecks);
      } else {
        const delta = plan.kind === "income" ? plan.amount_kopecks : -plan.amount_kopecks;
        account.balance_kopecks = sumKopecks(account.balance_kopecks, delta);
        if (plan.reserve_now) account.reserved_kopecks = sumKopecks(account.reserved_kopecks, -plan.amount_kopecks);
      }
    }
    available = flexible;
    for (const account of accounts.values()) {
      const free = accountAvailable(account);
      if (free < 0) issue ??= { kind: "account-deficit", date: day, account: account.name };
      available = sumKopecks(available, free);
    }
    if (available < 0) issue ??= { kind: "budget-deficit", date: day };
    if (date && day <= date) selected = { available, issue };
    else following.push({ date: day, available, issue });
    if (!issue && !earliestDate && (!date || day > date) && available >= costKopecks) earliestDate = day;
  }
  const hasProjectionData = date ? [...days.keys()].some((day) => day <= date) : days.size > 0;
  const firstGap = following.find((point) => point.issue || point.available < costKopecks);
  const risk: PurchaseRisk | null = selected.available >= costKopecks && firstGap
    ? { date: firstGap.date, shortfall: Math.max(0, sumKopecks(costKopecks, -firstGap.available)), issue: firstGap.issue ?? undefined }
    : null;
  const month = (date ?? snapshot.today).slice(0, 7);
  const limitHeadroom = monthlyHeadroom(snapshot, pending, month);
  let minimum = selected.available;
  let safeDate: string | null = null;
  let canCover = true;
  for (const point of [...following].reverse()) {
    minimum = Math.min(minimum, point.available);
    if (point.issue || point.available < costKopecks) canCover = false;
    if (canCover && point.available - costKopecks >= monthlyHeadroom(snapshot, pending, point.date.slice(0, 7))) {
      safeDate = point.date;
    }
  }
  const limitSafePrice = Math.max(0, sumKopecks(selected.available, -limitHeadroom));
  const limitRisk = selected.available >= costKopecks && limitHeadroom > 0 && costKopecks > limitSafePrice
    ? { limitHeadroom, month } : null;
  const savingsAvailable = summarizeBudget(snapshot).saved;
  const gap = Math.max(0, sumKopecks(costKopecks, -minimum));
  const movableSavingsPlan = pending.find((plan) => gap > 0 && plan.kind === "savings" && !plan.schedule_id
    && plan.amount_kopecks >= gap && plan.due_on >= snapshot.today
    && plan.due_on <= (firstGap?.date ?? date ?? snapshot.today));
  const lastScheduled = new Map<string, string>();
  for (const plan of snapshot.plans) {
    if (plan.schedule_id && plan.due_on > (lastScheduled.get(plan.schedule_id) ?? "")) lastScheduled.set(plan.schedule_id, plan.due_on);
  }
  const coverage = snapshot.schedules?.map(({ id }) => lastScheduled.get(id) ?? snapshot.today).sort()[0];
  return {
    ...selected, current, earliestDate, hasProjectionData, risk: risk ?? limitRisk, limitRisk,
    minimum, minimumDate: following.find((point) => point.available === minimum)?.date,
    limitHeadroom, projectionIssue: issue,
    safeDate: overdue || (safeDate && coverage && safeDate > coverage) ? null : safeDate, incomplete: overdue && !date,
    coverageEnd: date && coverage && date > coverage ? coverage : null,
    safePrice: Math.max(0, Math.min(minimum, limitSafePrice)),
    releaseAmount: gap > 0 && !firstGap?.issue && !selected.issue ? Math.min(gap, savingsAvailable) : 0,
    gap,
    movableSavingsPlan: !firstGap?.issue && !selected.issue && movableSavingsPlan
      ? { id: movableSavingsPlan.id, amount: movableSavingsPlan.amount_kopecks, date: movableSavingsPlan.due_on } : null,
  };
}

function monthlyHeadroom(snapshot: BudgetSnapshot, pending: BudgetPlan[], month: string) {
  if (!snapshot.limits?.length) return 0;
  const monthExpenses = pending.filter((plan) => plan.kind === "expense" && plan.due_on.startsWith(month));
  const configuredHeadroom = snapshot.limits.reduce((total, limit) => {
    const spent = month === snapshot.today.slice(0, 7) ? limit.spent_kopecks : 0;
    const planned = monthExpenses.filter((plan) => plan.category_id === limit.category_id)
      .reduce((sum, plan) => sumKopecks(sum, plan.amount_kopecks), 0);
    return sumKopecks(total, Math.max(0, sumKopecks(sumKopecks(limit.limit_kopecks, -spent), -planned)));
  }, 0);
  const unclassified = monthExpenses.filter((plan) => !plan.category_id)
    .reduce((total, plan) => sumKopecks(total, plan.amount_kopecks), 0);
  // An unclassified plan might already cover some of the monitored spending.
  return Math.max(0, sumKopecks(configuredHeadroom, -unclassified));
}
