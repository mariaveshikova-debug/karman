import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PocketShell } from "@/components/pocket-shell";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { getSupabaseConfig, isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { readPurchaseBudget } from "@/lib/supabase/purchase-budget";
import { PurchaseCheckForm } from "./purchase-check-form";
import { AdviceStatus } from "./advice-status";
import { isAdviceEnabled } from "@/lib/ollama";
import "../my-pocket.css";

export const metadata: Metadata = { title: "По карману ли покупка? — Карман" };
export const maxDuration = 110;

export default async function PurchaseCheckPage({ searchParams }: {
  searchParams: Promise<{ advice?: string | string[] }>;
}) {
  await connection();
  const { advice } = await searchParams;
  if (process.env.KARMAN_ADVICE_DEMO === "true" && (advice === "loading" || advice === "error" || advice === "timeout")) {
    return (
      <PocketShell title="Совет Кармана" backHref="/">
        <p className="pocket-description">Демонстрация состояния совета</p>
        <AdviceStatus kind={advice}>
          <Button asChild variant="secondary"><Link href="/purchase-check">К проверке покупки</Link></Button>
        </AdviceStatus>
      </PocketShell>
    );
  }
  if (!getSupabaseConfig()) notFound();

  const budget = await readPurchaseBudget();
  const budgetPlanning = isBudgetPlanningEnabled();
  if (budget.kind === "ready") return (
    <PurchaseCheckForm availableKopecks={budget.availableKopecks} today={"snapshot" in budget ? budget.snapshot?.today : undefined}
      adviceEnabled={budgetPlanning && isAdviceEnabled()} />
  );

  return (
    <PocketShell title="По карману ли покупка?" backHref="/" budgetPlanning={budgetPlanning}>
      {budget.kind === "empty" ? (
        <ScreenState kind="empty" title="Добавьте счёт" description="Для проверки покупки нужен хотя бы один счёт в бюджете.">
          <Button asChild><Link href={budgetPlanning ? "/accounts" : "/"}>{budgetPlanning ? "Добавить счёт" : "В мой карман"}</Link></Button>
        </ScreenState>
      ) : (
        <ScreenState kind="error" title="Не удалось загрузить бюджет">
          <Button asChild><a href="/purchase-check">Повторить</a></Button>
        </ScreenState>
      )}
    </PocketShell>
  );
}
