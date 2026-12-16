import type { SupabaseClient } from "@supabase/supabase-js";
import { accountAvailable, summarizeBudget, type BudgetSnapshot, type PlanKind } from "@/lib/budget";
import type { ExpenseDatabase } from "./expense-repository";

export type BudgetCommand =
  | { kind: "account"; requestId: string }
  | { kind: "pocket"; requestId: string; pocketId?: string }
  | { kind: "plan"; requestId: string; planId?: string }
  | { kind: "income-schedule"; requestId: string }
  | { kind: "expense-schedule"; requestId: string; scheduleId: string }
  | { kind: "limit"; requestId: string; limitId?: string }
  | { kind: "adjust" | "plan-status"; id: string };

const errors: Record<string, string> = {
  insufficient_budget_balance: "Недостаточно свободных средств в бюджете.",
  insufficient_account_balance: "Недостаточно свободных средств на выбранном счёте.",
  insufficient_pocket_balance: "В кармане недостаточно средств для этого действия.",
  budget_item_missing: "Запись недоступна или уже изменена.",
  budget_request_conflict: "Запрос уже сохранён с другими данными. Обновите страницу.",
  budget_plan_status: "План уже изменён. Обновите страницу.",
  invalid_plan_date: "Укажите дату не раньше сегодня.",
  invalid_plan_category: "Выберите действующую категорию.",
  invalid_plan_account: "Выберите счёт.",
  invalid_schedule_date: "Выберите дату в ближайшие 12 месяцев.",
  invalid_actual_income: "Введите фактическую сумму поступления больше нуля.",
  "Operation category must be active": "У плана больше нет действующей категории. Измените категорию в плане.",
};

type WriteRPC = "create_budget_account" | "save_pocket_with_schedule" | "adjust_pocket_account" | "save_flexible_plan"
  | "confirm_budget_plan" | "save_income_schedule" | "save_expense_schedule" | "save_category_limit";

export class SupabaseBudgetRepository {
  constructor(private readonly client: SupabaseClient<ExpenseDatabase>) {}

  async readSnapshot() {
    const { data, error } = await this.client.rpc("budget_snapshot");
    if (error || !data) throw new Error("Не удалось загрузить бюджет.");
    return data;
  }

  async readCategories() {
    const { data, error } = await this.client.from("categories").select("id, name, is_active").order("name");
    if (error) throw new Error("Не удалось загрузить категории.");
    return data;
  }

  async createAccount(requestId: string, name: string, opening: number) {
    return this.save("create_budget_account", { request_id: requestId, account_name: name, opening_kopecks: opening });
  }

  async savePocket(requestId: string, account: string, title: string, goal: number, id: string | undefined,
    schedule: { amount: number; cadence: "weekly" | "monthly"; date: string } | null) {
    return this.save("save_pocket_with_schedule", {
      request_id: requestId, account_id: account, pocket_title: title, goal_kopecks: goal, target_pocket_id: id ?? null,
      schedule_amount: schedule?.amount ?? null, cadence: schedule?.cadence ?? null, starts_on: schedule?.date ?? null,
    });
  }

  async saveIncome(request: string, title: string, amount: number | null, date: string | null, second: number | null) {
    return this.save("save_income_schedule", {
      request_id: request, schedule_title: title, schedule_amount: amount, starts_on: date, second_day: second,
    });
  }

  async saveLimit(request: string, id: string | undefined, category: string | null, amount: number | null) {
    return this.save("save_category_limit", { request_id: request, target_id: id ?? null, category, amount });
  }

  async saveRecurringExpense(request: string, scheduleId: string | null, planId: string | null,
    title: string | null, amount: number | null, date: string | null) {
    return this.save("save_expense_schedule", {
      request_id: request, target_schedule: scheduleId, target_plan: planId,
      schedule_title: title, schedule_amount: amount, starts_on: date,
    });
  }

  async adjustPocket(id: string, account: string, delta: number, request: string) {
    return this.save("adjust_pocket_account", { pocket_id: id, account_id: account, delta_kopecks: delta, request_id: request });
  }

  async savePlan(plan: {
    requestId: string; planId?: string; kind: PlanKind; title: string; amount: number; date: string;
    pocket: string | null;
  }) {
    return this.save("save_flexible_plan", {
      request_id: plan.requestId, target_id: plan.planId ?? null,
      plan_kind: plan.kind, plan_title: plan.title, plan_amount: plan.amount,
      plan_date: plan.date, plan_pocket: plan.pocket,
    });
  }

  async changePlan(id: string, action: "complete" | "undo" | "cancel", account: string | null, category: string | null, actual: number | null) {
    return this.save("confirm_budget_plan", {
      plan_id: id, plan_action: action, chosen_account: account, chosen_category: category, actual_amount: actual,
    });
  }

  private async save<Name extends WriteRPC>(name: Name, args: ExpenseDatabase["public"]["Functions"][Name]["Args"]) {
    const { error } = await this.client.rpc(name, args);
    if (!error) return null;
    if (Object.hasOwn(errors, error.message)) return errors[error.message];
    if (name === "save_category_limit" && error.code === "23505") return "Для этой категории уже есть бюджет.";
    if (error.code === "23503") return "Выбранный счёт, карман или категория недоступны.";
    return "Не удалось сохранить изменения. Повторите попытку.";
  }
}

export function spendableBudget(snapshot: BudgetSnapshot) {
  return {
    balances: Object.fromEntries(snapshot.accounts.map((account) => [account.id, accountAvailable(account)])),
    totalKopecks: summarizeBudget(snapshot).available,
  };
}
