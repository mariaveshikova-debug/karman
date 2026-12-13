"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "@/app/history/history.module.css";
import { OperationList } from "@/components/operation-list";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { historyExamples } from "@/lib/operations-demo";
import { readExpenseOperations, subscribeToExpenses, type ExpenseOperation } from "@/lib/operations";
import type { ScreenDataState } from "@/lib/screen-state";

type HistoryData = readonly ExpenseOperation[] | "loading" | "error";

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
  filterParam,
}: { preview?: ScreenDataState; filterParam?: string | string[] }) {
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
    if (preview) return;
    const unsubscribe = subscribeToExpenses(refresh);
    refresh();
    return unsubscribe;
  }, [preview, refresh]);

  const current = preview === undefined ? data : previews[preview];

  if (current === "loading") {
    return <ScreenState kind="loading" title="Загружаем операции…" />;
  }

  if (current === "error") {
    return (
      <ScreenState kind="error" title="Не удалось загрузить операции">
        {preview === "error" ? (
          <Button asChild><Link href="/history">Повторить</Link></Button>
        ) : (
          <Button type="button" onClick={refresh}>Повторить</Button>
        )}
      </ScreenState>
    );
  }

  const hasExpenses = filter === "all" || filter === "expense";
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
      {hasExpenses && current.length > 0 ? (
        <OperationList operations={current} />
      ) : hasExpenses ? (
        <ScreenState kind="empty" title="Пока нет операций" description="Запиши первый расход, и он появится в истории.">
          <Button asChild><Link href="/expenses/new">Записать расход</Link></Button>
        </ScreenState>
      ) : (
        <ScreenState kind="empty" title={filter === "income" ? "Пока нет доходов" : "Пока нет переводов"}>
          <Button asChild><Link href={allHref}>Показать все операции</Link></Button>
        </ScreenState>
      )}
    </>
  );
}
