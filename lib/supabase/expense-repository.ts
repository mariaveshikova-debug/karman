import type { SupabaseClient } from "@supabase/supabase-js";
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

type ExpenseAccount = { id: string; name: string; opening_balance_kopecks: number };
type ExpenseCategory = { id: string; code: string; name: string; is_active: boolean };
export type ExpenseCatalog = { accounts: ExpenseAccount[]; categories: ExpenseCategory[] };

// Keep this subset aligned with the reviewed SQL until the local database can generate types.
export type ExpenseDatabase = {
  public: {
    Tables: {
      operations: {
        Row: ExpenseRow;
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
    };
  };
};

const expenseSelection = "id, kind, currency, account_id, category_id, amount_kopecks, title, occurred_on, comment";
type SelectedExpenseRow = Omit<ExpenseRow, "created_at">;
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
      .order("occurred_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + expenseHistoryPageSize - 1);
    if (error) throw new Error("Не удалось загрузить операции.");
    return data.map(toExpense);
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
    const { data, error } = await this.client
      .from("operations")
      .select(expenseSelection)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error("Не удалось загрузить расход.");
    return data;
  }
}
