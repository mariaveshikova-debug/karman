import { expect, test } from "vitest";
import { forecastPurchase, isBudgetDate, summarizeBudget, visiblePlanGroups, type BudgetPlan, type BudgetSnapshot } from "@/lib/budget";

function plan(kind: BudgetPlan["kind"], amount: number, date: string, extra: Partial<BudgetPlan> = {}): BudgetPlan {
  return {
    id: kind, account_id: "a", pocket_id: null, category_id: null, title: kind,
    amount_kopecks: amount, due_on: date, kind, status: "pending", reserve_now: false, completed_on: null, ...extra,
  };
}

function budget(plans: BudgetPlan[] = []): BudgetSnapshot {
  return {
    today: "2026-12-16",
    accounts: [{ id: "a", name: "Основная карта", balance_kopecks: 2_000_000, saved_kopecks: 300_000, reserved_kopecks: 500_000 }],
    pockets: [],
    plans,
  };
}

test("суммы и сроки учитывают резерв аренды один раз, поступление и пополнение кармана", () => {
  const snapshot = budget([
    plan("savings", 100_000, "2026-12-20"),
    plan("expense", 500_000, "2026-12-17", { reserve_now: true }),
    plan("income", 400_000, "2026-12-20"),
  ]);
  const before = structuredClone(snapshot);
  expect(summarizeBudget(snapshot)).toEqual({
    balance: 2_000_000, saved: 300_000, reserved: 500_000, plannedExpenses: 500_000, available: 1_200_000,
  });
  expect(forecastPurchase(snapshot, 1_400_000, null)).toMatchObject({ available: 1_200_000, earliestDate: "2026-12-20" });
  expect(forecastPurchase(snapshot, 1_400_000, "2026-12-17")).toMatchObject({ available: 1_200_000, issue: null });
  expect(forecastPurchase(snapshot, 1_500_000, "2026-12-20")).toMatchObject({ available: 1_500_000, issue: null });
  expect(forecastPurchase(snapshot, 1_500_001, "2026-12-20").earliestDate).toBeNull();
  expect(snapshot).toEqual(before);
});

test("выполненные и отменённые планы не участвуют в прогнозе, незарезервированный расход включается на дату", () => {
  const snapshot = budget([
    plan("income", 999, "2026-12-16", { status: "completed" }),
    plan("expense", 500, "2026-12-17", { status: "cancelled" }),
    plan("expense", 1, "2026-12-17"),
  ]);
  expect(forecastPurchase(snapshot, 1_200_000, "2026-12-16").available).toBe(1_200_000);
  expect(forecastPurchase(snapshot, 1_200_000, "2026-12-17").available).toBe(1_199_999);
  expect(summarizeBudget(snapshot).plannedExpenses).toBe(1);
});

test("пустой календарь и просроченный план не дают вымышленной даты", () => {
  expect(forecastPurchase(budget(), 1_200_001, "2027-01-01")).toMatchObject({
    available: 1_200_000, earliestDate: null, hasProjectionData: false,
  });
  const overdue = budget([plan("expense", 500_000, "2026-12-15", { reserve_now: true })]);
  expect(forecastPurchase(overdue, 1, null)).toMatchObject({ available: 1_200_000, issue: null });
  expect(forecastPurchase(overdue, 1, "2026-12-16").issue).toEqual({ kind: "overdue" });
});

test("дефицит на одном счёте нельзя скрыть положительным общим остатком", () => {
  const snapshot = budget([plan("expense", 1, "2026-12-18", { account_id: "b" })]);
  snapshot.accounts.push({ id: "b", name: "Наличные", balance_kopecks: 0, saved_kopecks: 0, reserved_kopecks: 0 });
  expect(forecastPurchase(snapshot, 100, "2026-12-17").issue).toBeNull();
  expect(forecastPurchase(snapshot, 100, "2026-12-18").issue).toEqual({
    kind: "account-deficit", account: "Наличные", date: "2026-12-18",
  });
  expect(isBudgetDate("2026-02-29")).toBe(false);
  expect(isBudgetDate("2028-02-29")).toBe(true);
});

test("покупка сейчас создаёт будущий дефицит, а гибкие планы учитываются без привязки к счёту", () => {
  const snapshot = budget([
    plan("expense", 500_000, "2026-12-17", { account_id: null }),
    plan("income", 600_000, "2026-12-20", { account_id: null }),
  ]);
  expect(forecastPurchase(snapshot, 900_000, null)).toMatchObject({
    available: 1_200_000, risk: { date: "2026-12-17", shortfall: 200_000 }, safePrice: 700_000,
    safeDate: "2026-12-20", releaseAmount: 200_000,
  });
  expect(forecastPurchase(snapshot, 900_000, "2026-12-20")).toMatchObject({ available: 1_300_000, risk: null });
});

test("остаток лимита — отдельный риск; факт и планы в нём не вычитаются повторно", () => {
  const snapshot = budget([
    plan("expense", 500_000, "2026-12-17", { reserve_now: true, category_id: "home" }),
    plan("expense", 50_000, "2026-12-18", { account_id: null }),
  ]);
  snapshot.limits = [{ id: "limit", category_id: "home", category: "Дом", spent_kopecks: 250_000, limit_kopecks: 1_000_000 }];
  expect(forecastPurchase(snapshot, 1_000_001, null)).toMatchObject({
    available: 1_200_000, safePrice: 1_000_000,
    risk: { limitHeadroom: 200_000, month: "2026-12" },
  });
  expect(forecastPurchase(snapshot, 1_000_000, null).risk).toBeNull();
  expect(summarizeBudget(snapshot).available).toBe(1_200_000);
});

test("список оставляет одно ожидаемое событие, но прогноз учитывает последующие платежи", () => {
  const first = plan("expense", 100_000, "2026-12-20", { id: "first", schedule_id: "rent", account_id: null });
  const second = plan("expense", 100_000, "2027-01-20", { id: "second", schedule_id: "rent", account_id: null });
  const far = plan("expense", 200_000, "2027-02-20", { id: "far", account_id: null });
  const plans = [first, second, far];
  const snapshot = budget(plans);
  expect(visiblePlanGroups(plans, snapshot.today)).toEqual({ upcoming: [first], later: [far] });
  expect(visiblePlanGroups([{ ...first, status: "completed" }, second, far], snapshot.today).upcoming).toEqual([second]);
  expect(forecastPurchase(snapshot, 1_000_000, "2027-01-21").available).toBe(1_000_000);
});
