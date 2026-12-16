"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "@/app/history/history.module.css";
import { OperationList } from "@/components/operation-list";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { historyExamples } from "@/lib/operations-demo";
import { readExpenseOperations, subscribeToExpenses } from "@/lib/operations";
import type { StoredHistoryOperation } from "@/lib/supabase/expense-repository";
import type { ScreenDataState } from "@/lib/screen-state";

type HistoryData = readonly StoredHistoryOperation[] | "loading" | "error";

const previews = {
  loading: "loading",
  empty: [],
  error: "error",
  success: historyExamples,
} satisfies Record<ScreenDataState, HistoryData>;

const filters = [
  { value: "all", label: "Все" },
  { value: "expense", label: "Расходы" },
  { value: "income", label: "Доходы" },
  { value: "transfer", label: "Переводы" },
] as const;

export function OperationHistory({
  preview,
  filterParam, live, deleteExpense,
}: {
  preview?: ScreenDataState;
  filterParam?: string | string[];
  deleteExpense?: (id: string) => Promise<void>;
  live?: {
    data: HistoryData;
    accounts: Record<string, string>;
    categories: Record<string, string>;
    categoryCodes: Record<string, string>;
    page: number;
    hasMore: boolean;
    budgetPlanning?: boolean;
  };
}) {
  const [data, setData] = useState<HistoryData>("loading");
  const filter = filters.find(({ value }) => value === filterParam)?.value ?? "all";

  const refresh = useCallback(() => {
    try {
      setData(readExpenseOperations());
    } catch {
      setData("error");
    }
  }, []);

  useEffect(() => {
    if (preview || live) return;
    const unsubscribe = subscribeToExpenses(refresh);
    refresh();
    return unsubscribe;
  }, [preview, refresh, live]);

  const current = live ? live.data : preview === undefined ? data : previews[preview];

  const hasExpenses = filter === "all" || filter === "expense";
  const showsOperations = hasExpenses || (filter === "income" && live?.budgetPlanning);
  const allHref = { pathname: "/history", query: preview ? { state: preview } : {} };

  return (
    <>
      <nav className={styles.filters} aria-label="Виды операций">
        {filters.map(({ value, label }) => (
          <Link
            key={value}
            href={{
              pathname: allHref.pathname,
              query: { ...allHref.query, ...(value === "all" ? {} : { type: value }) },
            }}
            aria-current={filter === value ? "true" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {current === "loading" ? (
        <ScreenState kind="loading" title="Загружаем операции…" />
      ) : current === "error" ? (
        <ScreenState kind="error" title="Не удалось загрузить операции">
          {preview === "error" || live ? (
            <Button asChild><Link href={live
              ? { pathname: "/history", query: { page: live.page, type: filter } }
              : "/history"}>Повторить</Link></Button>
          ) : <Button type="button" onClick={refresh}>Повторить</Button>}
        </ScreenState>
      ) : showsOperations && current.length > 0 ? (
        <OperationList operations={current} accounts={live?.accounts} categories={live?.categories} categoryCodes={live?.categoryCodes} onDelete={deleteExpense} />
      ) : hasExpenses ? (
        <ScreenState kind="empty" title="Пока нет операций" description="Запишите первый расход, и он появится в истории.">
          <Button asChild><Link href="/expenses/new">Записать расход</Link></Button>
        </ScreenState>
      ) : (
        <ScreenState kind="empty" title={filter === "income" ? "Пока нет доходов" : "Пока нет переводов"}>
          <Button asChild><Link href={allHref}>Показать все операции</Link></Button>
        </ScreenState>
      )}
      {live && showsOperations && Array.isArray(current) && (live.page > 1 || live.hasMore) && (
        <div>
          {live.page > 1 && <Button asChild variant="secondary"><Link href={{ pathname: "/history", query: { page: live.page - 1, type: filter } }}>Назад</Link></Button>}
          {live.hasMore && <Button asChild variant="secondary"><Link href={{ pathname: "/history", query: { page: live.page + 1, type: filter } }}>Ещё операции</Link></Button>}
        </div>
      )}
    </>
  );
}
