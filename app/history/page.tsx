import type { Metadata } from "next";
import { OperationHistory } from "@/components/operation-history";
import { PocketShell } from "@/components/pocket-shell";
import { readScreenDataState } from "@/lib/screen-state";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { requireExpenseRepository } from "@/lib/supabase/server";
import { expenseHistoryPageSize } from "@/lib/supabase/expense-repository";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { removeExpense } from "@/app/expenses/actions";
import Link from "next/link";

export const metadata: Metadata = {
  title: "История операций — Карман",
  description: "Записанные расходы по датам",
};

export default async function HistoryPage({ searchParams }: PageProps<"/history">) {
  const { state, type, page: pageParam, operation } = await searchParams;
  const matched = readScreenDataState(state);
  const preview = state === "success" || matched !== "success" ? matched : undefined;
  if (getSupabaseConfig() && !preview) {
    const repository = await requireExpenseRepository();
    const parsedPage = typeof pageParam === "string" ? Number(pageParam) : 1;
    const page = Number.isSafeInteger(parsedPage) && parsedPage >= 1 && parsedPage <= 1_000_000 ? parsedPage : 1;
    const data = await Promise.all([
      repository.list((page - 1) * expenseHistoryPageSize),
      repository.readCatalog(),
    ]).catch(() => null);
    return (
      <PocketShell title="История операций" currentSection="history">
        {operation === "error" ? (
          <ScreenState kind="error" title="Не удалось удалить расход">
            <Button asChild><Link href="/history">К истории</Link></Button>
          </ScreenState>
        ) : null}
        <OperationHistory filterParam={type} deleteExpense={removeExpense} live={{
          data: data?.[0] ?? "error",
          accounts: Object.fromEntries(data?.[1].accounts.map((account) => [account.id, account.name]) ?? []),
          categories: Object.fromEntries(data?.[1].categories.map((category) => [category.id, category.name]) ?? []),
          categoryCodes: Object.fromEntries(data?.[1].categories.map((category) => [category.id, category.code]) ?? []),
          page,
          hasMore: data?.[0].length === expenseHistoryPageSize,
        }} />
      </PocketShell>
    );
  }

  return (
    <PocketShell title="История операций" currentSection="history">
      <OperationHistory key={preview ?? "live"} preview={preview} filterParam={type} />
    </PocketShell>
  );
}
