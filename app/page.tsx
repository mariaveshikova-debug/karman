import type { Metadata } from "next";
import Link from "next/link";
import { PocketOverview, SavedPocketOverview } from "@/components/pocket-overview";
import { LiveBudgetOverview } from "@/components/budget-summary";
import { PocketShell } from "@/components/pocket-shell";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { readScreenDataState } from "@/lib/screen-state";
import { getSupabaseConfig, isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { requireBudgetRepository, requireExpenseRepository } from "@/lib/supabase/server";
import "./my-pocket.css";

export const metadata: Metadata = {
  title: "Мой карман — Карман",
  description: "Доступные деньги, накопительные карманы и ближайшие планы",
};

export default async function Home({ searchParams }: PageProps<"/">) {
  const { state } = await searchParams;
  if (getSupabaseConfig() && state !== "success" && readScreenDataState(state) === "success") {
    if (isBudgetPlanningEnabled()) {
      const repository = await requireBudgetRepository();
      const snapshot = await repository.readSnapshot().catch(() => null);
      return (
        <PocketShell title="Мой карман" showProfile budgetPlanning>
          {snapshot?.accounts.length ? <LiveBudgetOverview snapshot={snapshot} />
            : snapshot ? (
              <ScreenState kind="empty" title="Настройте свой бюджет" description="Добавьте счёт с текущим остатком, чтобы начать планировать.">
                <Button asChild><Link href="/accounts">Добавить счёт</Link></Button>
              </ScreenState>
            ) : <HomeContent state="error" />}
        </PocketShell>
      );
    }
    const repository = await requireExpenseRepository();
    const budget = await repository.readBudget().catch(() => null);
    return (
      <PocketShell title="Мой карман" showProfile>
        {budget?.has_accounts
          ? <PocketOverview initialBalance={budget.total_kopecks} purchaseCheckHref="/purchase-check" />
          : <HomeContent state={budget ? "empty" : "error"} />}
      </PocketShell>
    );
  }

  return (
    <PocketShell title="Мой карман">
      <HomeContent state={state} />
    </PocketShell>
  );
}

function HomeContent({ state }: { state: string | string[] | undefined }) {
  switch (readScreenDataState(state)) {
    case "loading":
      return <ScreenState kind="loading" title="Загружаем твой бюджет…" />;
    case "empty":
      return (
        <ScreenState
          kind="empty"
          title="Настрой свой бюджет"
          description="Добавь счета, накопления и планы, чтобы узнать, сколько денег можно потратить"
        >
          <Button type="button" disabled>Настроить бюджет</Button>
        </ScreenState>
      );
    case "error":
      return (
        <ScreenState kind="error" title="Не удалось загрузить данные">
          <Button asChild>
            <Link href="/">Повторить</Link>
          </Button>
        </ScreenState>
      );
    default:
      return state === "success" ? <PocketOverview /> : <SavedPocketOverview />;
  }
}
