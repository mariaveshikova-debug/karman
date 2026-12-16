import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getSupabaseConfig, isBudgetPlanningEnabled } from "./config";
import { SupabaseExpenseRepository, type ExpenseDatabase } from "./expense-repository";
import { SupabaseBudgetRepository } from "./budget-repository";

export async function createSupabaseServerClient() {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Supabase is disabled.");
  const jar = await cookies();
  return createServerClient<ExpenseDatabase>(config.url, config.key, {
    cookieOptions: config.cookieOptions,
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        try {
          for (const { name, value, options } of values) jar.set(name, value, options);
        } catch {
          // Server Components are read-only. Proxy refreshes the browser's cookies.
        }
      },
    },
  });
}

export const requireSupabaseUser = cache(async () => {
  const client = await createSupabaseServerClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) redirect("/login");

  const role = await client.rpc("is_app_admin");
  if (role.error) throw new Error("Не удалось проверить доступ.");
  return { client, isAdmin: role.data, email: data.user.email };
});

export async function requireExpenseRepository() {
  const { client, isAdmin } = await requireSupabaseUser();
  if (isAdmin) redirect("/admin/categories");
  return new SupabaseExpenseRepository(client);
}

export async function requireBudgetRepository() {
  const { client, isAdmin } = await requireSupabaseUser();
  if (isAdmin) redirect("/admin/categories");
  return new SupabaseBudgetRepository(client);
}

export async function requirePlanningRepository() {
  if (!isBudgetPlanningEnabled() || !getSupabaseConfig()) notFound();
  return requireBudgetRepository();
}
