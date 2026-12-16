import type { ReactNode } from "react";
import Link from "next/link";
import { PocketIcon } from "@/components/pocket-icon";
import { SavingsProgress } from "@/components/savings-progress";
import { Button } from "@/components/ui/button";
import { displayBudgetDate, summarizeBudget, type BudgetSnapshot } from "@/lib/budget";
import { formatRubles } from "@/lib/my-pocket";

export function BudgetAmount({ amount }: { amount: number }) {
  return formatRubles(amount / 100);
}

export function BudgetBreakdown({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="pocket-breakdown">
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export function LiveBudgetOverview({ snapshot }: { snapshot: BudgetSnapshot }) {
  const totals = summarizeBudget(snapshot);
  const plans = snapshot.plans.filter((plan) => plan.status === "pending").slice(0, 3);
  return (
    <>
      <section className="pocket-panel pocket-available" aria-labelledby="live-available">
        <h2 id="live-available" className="pocket-metric-label">Можно потратить сейчас</h2>
        <p className="pocket-amount"><BudgetAmount amount={totals.available} /></p>
        <p className="pocket-description">Свободные деньги с учётом накоплений и резервов</p>
      </section>
      <section className="pocket-panel pocket-balance pb-ui-14" aria-labelledby="live-balance">
        <h2 id="live-balance" className="pocket-metric-label">Всего денег</h2>
        <p className="pocket-amount"><BudgetAmount amount={totals.balance} /></p>
        <BudgetBreakdown rows={[
          ["В накопительных карманах", <BudgetAmount amount={totals.saved} />],
          ["Запланированные расходы", <BudgetAmount amount={totals.plannedExpenses} />],
          ["Из них зарезервировано", <BudgetAmount amount={totals.reserved} />],
        ]} />
        <Button asChild variant="ghost"><Link href="/accounts">Подробнее о деньгах <PocketIcon name="chevron" /></Link></Button>
      </section>
      <Link className="pocket-callout pocket-purchase hover:bg-muted focus-visible:outline-2 outline-primary" href="/purchase-check">
        <span className="pocket-icon-tile"><PocketIcon name="cart" /></span>
        <div><h2>По карману ли покупка?</h2><p className="pocket-description">Проверьте покупку сейчас или на выбранную дату</p></div>
      </Link>
      <section aria-labelledby="live-pockets">
        <div className="pocket-section-heading">
          <h2 id="live-pockets">Мои карманы</h2>
          <Button asChild variant="ghost" size="sm"><Link href="/pockets">Все <PocketIcon name="chevron" /></Link></Button>
        </div>
        {snapshot.pockets.length === 0 ? (
          <Button asChild variant="secondary"><Link href="/pockets">Создать карман</Link></Button>
        ) : (
          <ul className="grid gap-ui-8">
            {snapshot.pockets.slice(0, 3).map((pocket) => (
              <li key={pocket.id}>
                <Link className="pocket-callout hover:bg-muted break-words" href={`/pockets/${pocket.id}`}>
                  <span className="pocket-icon-tile"><PocketIcon name="piggy" /></span>
                  <div className="grid gap-ui-4">
                    <h3 className="font-semibold">{pocket.title}</h3>
                    <p className="pocket-description"><BudgetAmount amount={pocket.saved_kopecks} /> из <BudgetAmount amount={pocket.goal_kopecks} /></p>
                    <SavingsProgress title={pocket.title} saved={pocket.saved_kopecks} goal={pocket.goal_kopecks} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="live-plans">
        <div className="pocket-section-heading">
          <h2 id="live-plans">Ближайшие планы</h2>
          <Button asChild variant="ghost" size="sm"><Link href="/plans">Все <PocketIcon name="chevron" /></Link></Button>
        </div>
        {plans.length ? (
          <ul className="pocket-panel pocket-plans">
            {plans.map((plan) => (
              <li className="pocket-plan" key={plan.id}>
                <span className="pocket-icon-tile"><PocketIcon name="calendar" /></span>
                <div className="break-words"><h3>{plan.title}</h3><p className="pocket-description">{displayBudgetDate(plan.due_on)}</p></div>
                <p className="pocket-plan-budget"><BudgetAmount amount={plan.amount_kopecks} /></p>
              </li>
            ))}
          </ul>
        ) : <Button asChild variant="secondary"><Link href="/plans/form">Добавить план</Link></Button>}
      </section>
    </>
  );
}
