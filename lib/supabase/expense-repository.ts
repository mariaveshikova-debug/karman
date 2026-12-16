import type { SupabaseClient } from "@supabase/supabase-js";
import type { BudgetSnapshot, PlanKind } from "@/lib/budget";
import { isBudgetPlanningEnabled } from "./config";
import { isBalanceError } from "@/lib/expense-balance";
import { validateExpenseWithOptions, type ExpenseDraft, type ExpenseFields, type ExpenseOperation } from "@/lib/operations";

type StoredExpenseDraft = ExpenseDraft<string, string>;
type StoredExpense = ExpenseOperation<string, string>;

type ExpenseColumns = {
  account_id: string;
  category_id: string;
  amount_kopecks: number;
  title: string;
  occurred_on: string;
  comment: string;
};

type ExpenseRow = ExpenseColumns & {
  id: string;
  kind: "expense";
  currency: "RUB";
  created_at: string;
};

export type StoredHistoryOperation = StoredExpense & { planId?: string } | {
  id: string; type: "income"; title: string; amountKopecks: number; accountId: string; date: string; planId: string;
};

type ExpenseAccount = { id: string; name: string; opening_balance_kopecks: number };
type ExpenseCategory = { id: string; code: string; name: string; is_active: boolean };
export type ExpenseCatalog = { accounts: ExpenseAccount[]; categories: ExpenseCategory[] };

// Keep this subset aligned with the reviewed SQL until the local database can generate types.
export type ExpenseDatabase = {
  public: {
    Tables: {
      operations: {
        Row: Omit<ExpenseRow, "kind" | "category_id"> & {
          kind: "expense" | "income"; category_id: string | null; plan_id: string | null;
        };
        Insert: ExpenseColumns & { id: string };
        Update: Partial<ExpenseColumns>;
        Relationships: [];
      };
      accounts: { Row: ExpenseAccount; Insert: never; Update: never; Relationships: [] };
      categories: {
        Row: ExpenseCategory;
        Insert: Pick<ExpenseCategory, "code" | "name">;
        Update: Partial<Pick<ExpenseCategory, "name" | "is_active">>;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      is_app_admin: { Args: never; Returns: boolean };
      delete_unused_category: { Args: { category_id: string }; Returns: "deleted" | "missing" | "in_use" };
      expense_budget: { Args: never; Returns: { has_accounts: boolean; total_kopecks: number }[] };
      budget_snapshot: { Args: never; Returns: BudgetSnapshot };
      create_budget_account: { Args: { request_id: string; account_name: string; opening_kopecks: number }; Returns: string };
      save_savings_pocket: {
        Args: { request_id: string; account_id: string; pocket_title: string; goal_kopecks: number; target_pocket_id?: string | null };
        Returns: string;
      };
      adjust_savings_pocket: { Args: { pocket_id: string; delta_kopecks: number; request_id: string }; Returns: undefined };
      adjust_pocket_account: { Args: { pocket_id: string; account_id: string; delta_kopecks: number; request_id: string }; Returns: undefined };
      save_pocket_with_schedule: {
        Args: { request_id: string; account_id: string; pocket_title: string; goal_kopecks: number; target_pocket_id: string | null;
          schedule_amount: number | null; cadence: string | null; starts_on: string | null };
        Returns: string;
      };
      save_income_schedule: {
        Args: { request_id: string; schedule_title: string; schedule_amount: number | null; starts_on: string | null; second_day: number | null };
        Returns: undefined;
      };
      save_category_limit: {
        Args: { request_id: string; target_id: string | null; category: string | null; amount: number | null };
        Returns: undefined;
      };
      save_flexible_plan: {
        Args: { request_id: string; target_id: string | null; plan_kind: PlanKind; plan_title: string; plan_amount: number; plan_date: string; plan_pocket: string | null };
        Returns: string;
      };
      execute_budget_plan: {
        Args: { plan_id: string; plan_action: "complete" | "undo" | "cancel"; chosen_account: string | null; chosen_category: string | null };
        Returns: undefined;
      };
      confirm_budget_plan: {
        Args: { plan_id: string; plan_action: "complete" | "undo" | "cancel"; chosen_account: string | null;
          chosen_category: string | null; actual_amount: number | null };
        Returns: undefined;
      };
      save_expense_schedule: {
        Args: { request_id: string; target_schedule: string | null; target_plan: string | null; schedule_title: string | null;
          schedule_amount: number | null; starts_on: string | null };
        Returns: undefined;
      };
      save_budget_plan: {
        Args: {
          request_id: string; plan_kind: PlanKind; plan_title: string; plan_amount: number; plan_date: string;
          plan_account: string; plan_pocket: string | null; plan_category: string | null; plan_reserve: boolean;
          target_plan_id?: string | null;
        };
        Returns: string;
      };
      change_budget_plan: { Args: { plan_id: string; plan_action: "complete" | "undo" | "cancel" }; Returns: undefined };
    };
  };
};

const expenseSelection = "id, kind, currency, account_id, category_id, amount_kopecks, title, occurred_on, comment";
type SelectedExpenseRow = Omit<ExpenseRow, "created_at" | "kind" | "category_id"> & {
  kind: "expense" | "income"; category_id: string | null;
};
export const expenseHistoryPageSize = 100;

export function validateStoredExpense(
  fields: ExpenseFields,
  today: string,
  catalog: ExpenseCatalog,
  existingCategoryId?: string,
) {
  return validateExpenseWithOptions(fields, today, {
    hasAccount: (id): id is string => catalog.accounts.some((account) => account.id === id),
    hasCategory: (id): id is string => catalog.categories.some(
      (category) => category.id === id && (category.is_active || id === existingCategoryId),
    ),
  });
}

function toExpense(row: SelectedExpenseRow): StoredExpense {
  if (row.kind !== "expense" || !row.category_id) throw new Error("Расход недоступен.");
  return {
    id: row.id,
    type: row.kind,
    currency: row.currency,
    accountId: row.account_id,
    categoryId: row.category_id,
    amountKopecks: row.amount_kopecks,
    title: row.title,
    date: row.occurred_on,
    comment: row.comment,
  };
}

function toColumns(draft: StoredExpenseDraft): ExpenseColumns {
  return {
    account_id: draft.accountId,
    category_id: draft.categoryId,
    amount_kopecks: draft.amountKopecks,
    title: draft.title,
    occurred_on: draft.date,
    comment: draft.comment,
  };
}

// The server supplies a request-scoped client with the user's verified session.
export class SupabaseExpenseRepository {
  constructor(private readonly client: SupabaseClient<ExpenseDatabase>) {}

  async readCatalog(): Promise<ExpenseCatalog> {
    const [accounts, categories] = await Promise.all([
      this.client.from("accounts").select("id, name, opening_balance_kopecks").order("name").order("id"),
      this.client.from("categories").select("id, code, name, is_active").order("name").order("id"),
    ]);
    if (accounts.error || categories.error) throw new Error("Не удалось загрузить счета и категории.");
    return { accounts: accounts.data, categories: categories.data };
  }

  async readBudget() {
    const { data, error } = await this.client.rpc("expense_budget").single();
    if (error || !Number.isSafeInteger(data.total_kopecks)) {
      throw new Error("Не удалось загрузить бюджет.");
    }
    return data;
  }

  async readAccountBalances(accounts: ExpenseCatalog["accounts"]) {
    const balances = new Map(accounts.map((account) => [account.id, account.opening_balance_kopecks]));
    if (balances.size === 0) return {};
    for (let offset = 0; ; offset += expenseHistoryPageSize) {
      const { data, error } = await this.client.from("operations").select("account_id, amount_kopecks")
        .order("id").range(offset, offset + expenseHistoryPageSize - 1);
      if (error) throw new Error("Не удалось загрузить остатки по счетам.");
      for (const { account_id, amount_kopecks } of data) {
        const balance = balances.get(account_id);
        if (balance !== undefined) balances.set(account_id, balance - amount_kopecks);
      }
      if (data.length < expenseHistoryPageSize) return Object.fromEntries(balances);
    }
  }

  async list(offset = 0): Promise<StoredExpense[]> {
    const { data, error } = await this.client
      .from("operations")
      .select(expenseSelection)
      .eq("kind", "expense")
      .order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + expenseHistoryPageSize - 1);
    if (error) throw new Error("Не удалось загрузить операции.");
    return data.map(toExpense);
  }

  async listWithPlans(offset: number, filter?: "income" | "expense"): Promise<StoredHistoryOperation[]> {
    let query = this.client.from("operations").select(`${expenseSelection}, plan_id`);
    if (filter) query = query.eq("kind", filter);
    const { data, error } = await query.order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + expenseHistoryPageSize - 1);
    if (error) throw new Error("Не удалось загрузить операции.");
    return data.map((row) => {
      if (row.kind === "expense") return { ...toExpense(row), planId: row.plan_id ?? undefined };
      if (!row.plan_id) throw new Error("Не найден план поступления.");
      return {
        id: row.id, type: "income", title: row.title, amountKopecks: row.amount_kopecks,
        accountId: row.account_id, date: row.occurred_on, planId: row.plan_id,
      };
    });
  }

  async read(id: string): Promise<StoredExpense | null> {
    const row = await this.readRow(id);
    return row && toExpense(row);
  }

  async create(id: string, draft: StoredExpenseDraft): Promise<StoredExpense> {
    const columns = toColumns(draft);
    const { data, error } = await this.client
      .from("operations")
      .insert({ id, ...columns })
      .select(expenseSelection)
      .single();
    if (!error) return toExpense(data);

    // Retry with the same ID after an uncertain response. Never replace an existing row.
    if (error.code === "23505") {
      const current = await this.readRow(id);
      if (current && Object.entries(columns).every(([key, value]) => current[key as keyof ExpenseColumns] === value)) {
        return toExpense(current);
      }
    }

    if (error.code === "P0001" && isBalanceError(error.message)) throw new Error(error.message);
    throw new Error("Не удалось записать расход.");
  }

  async update(id: string, draft: StoredExpenseDraft): Promise<StoredExpense | null> {
    const { data, error } = await this.client
      .from("operations")
      .update(toColumns(draft))
      .eq("id", id)
      .select(expenseSelection)
      .maybeSingle();
    if (error?.code === "P0001" && isBalanceError(error.message)) throw new Error(error.message);
    if (error) throw new Error("Не удалось изменить расход.");
    return data && toExpense(data);
  }

  async delete(id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("operations")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();
    if (error) throw new Error("Не удалось удалить расход.");
    return data !== null;
  }

  private async readRow(id: string): Promise<SelectedExpenseRow | null> {
    let query = this.client.from("operations").select(expenseSelection).eq("id", id);
    if (isBudgetPlanningEnabled()) query = query.eq("kind", "expense").is("plan_id", null);
    const { data, error } = await query.maybeSingle();
    if (error) throw new Error("Не удалось загрузить расход.");
    return data;
  }
}
