import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { BudgetAmount, BudgetBreakdown } from "@/components/budget-summary";
import { PocketIcon } from "@/components/pocket-icon";
import { PocketShell } from "@/components/pocket-shell";
import { SavingsProgress } from "@/components/savings-progress";
import { Button } from "@/components/ui/button";
import { displayBudgetDate } from "@/lib/budget";
import { requirePlanningRepository } from "@/lib/supabase/server";

export default async function PocketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accounts, plans, pockets, allocations, schedules } = await (await requirePlanningRepository()).readSnapshot();
  const pocket = pockets.find((item) => item.id === id);
  if (!pocket) notFound();
  const balances = accounts.flatMap<[string, ReactNode]>((account) => {
    const saved = allocations?.find((item) => item.pocket_id === id && item.account_id === account.id)?.saved_kopecks;
    return saved ? [[account.name, <BudgetAmount key={account.id} amount={saved} />]] : [];
  });
  const schedule = schedules?.find((item) => item.pocket_id === id);
  const next = plans.find((plan) => plan.pocket_id === id && plan.status === "pending");
  const base = "/pockets/" + id;

  return (
    <PocketShell title={pocket.title} backHref="/pockets" showWordmark={false} budgetPlanning
      headerAction={<Link className="pocket-icon-action" href={base + "/edit"} aria-label="Редактировать карман"><PocketIcon name="pencil" /></Link>}>
      <section className="pocket-panel pocket-balance pb-ui-14" aria-labelledby="pocket-saved">
        <h2 id="pocket-saved" className="pocket-metric-label">Накоплено</h2>
        <p className="pocket-amount"><BudgetAmount amount={pocket.saved_kopecks} /></p>
        <SavingsProgress title={pocket.title} saved={pocket.saved_kopecks} goal={pocket.goal_kopecks} size="detail" />
        <BudgetBreakdown rows={[
          ["Цель", <BudgetAmount amount={pocket.goal_kopecks} />],
          ["Осталось накопить", <BudgetAmount amount={Math.max(0, pocket.goal_kopecks - pocket.saved_kopecks)} />],
        ]} />
      </section>
      {balances.length > 0 && (
        <section className="pocket-panel grid gap-ui-12 p-ui-16">
          <h2 className="text-pocket-heading font-bold">Накопления по счетам</h2>
          <BudgetBreakdown rows={balances} />
        </section>
      )}
      {(schedule || next) && (
        <section className="pocket-panel grid gap-ui-12 p-ui-16">
          <h2 className="text-pocket-heading font-bold">План пополнения</h2>
          {schedule && <p><BudgetAmount amount={schedule.amount_kopecks} /> {schedule.cadence === "weekly" ? "раз в неделю" : "раз в месяц"}</p>}
          {next && <Link className="pocket-description underline" href={"/plans?plan=" + next.id}>
            {displayBudgetDate(next.due_on)} · <BudgetAmount amount={next.amount_kopecks} />
          </Link>}
        </section>
      )}
      <div className="mt-auto grid gap-ui-8">
        <Button asChild><Link href={base + "/reserve"}>Отложить деньги</Link></Button>
        <Button asChild variant="secondary"><Link href={base + "/release"}>Освободить деньги</Link></Button>
      </div>
    </PocketShell>
  );
}
