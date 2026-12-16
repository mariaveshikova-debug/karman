"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { PocketIcon } from "@/components/pocket-icon";
import { SavingsPocketCard } from "@/components/savings-pocket-card";
import { Button } from "@/components/ui/button";
import { readInitialBalance, subscribeToInitialBalance } from "@/lib/initial-balance";
import { getPocketBudget } from "@/lib/my-pocket-demo";
import { calculateOverviewAfterExpenses, formatRubles } from "@/lib/my-pocket";
import { getRecordedExpenseTotal, subscribeToExpenses } from "@/lib/operations";

function getServerInitialBalance() {
  return null;
}

function getServerExpenseTotal() {
  return 0;
}

export function SavedPocketOverview() {
  const initialBalance = useSyncExternalStore(subscribeToInitialBalance, readInitialBalance, getServerInitialBalance);
  const expensesKopecks = useSyncExternalStore(subscribeToExpenses, getRecordedExpenseTotal, getServerExpenseTotal);
  return <PocketOverview initialBalance={initialBalance} expensesKopecks={expensesKopecks} />;
}

export function PocketOverview({
  initialBalance = null,
  expensesKopecks = 0,
  purchaseCheckHref,
}: { initialBalance?: number | null; expensesKopecks?: number; purchaseCheckHref?: string }) {
  const personal = initialBalance !== null;
  const budget = getPocketBudget(initialBalance);
  const { total, saved, reserved, available } = calculateOverviewAfterExpenses(budget, expensesKopecks);
  const breakdown = [
    { label: "В накопительных карманах", amount: saved },
    { label: "Запланированные расходы", amount: reserved },
    { label: "Свободно", amount: available },
  ];
  const purchaseCallout = (
    <>
      <span className="pocket-icon-tile"><PocketIcon name="cart" /></span>
      <div>
        <h2 id="purchase-title">По карману ли покупка?</h2>
        <p className="pocket-description">Проверь, можно ли купить без вреда бюджету</p>
      </div>
    </>
  );

  return (
    <>
      <section className="pocket-panel pocket-available" aria-labelledby="available-title">
        <h2 id="available-title" className="pocket-metric-label">Можно потратить</h2>
        <p className="pocket-amount">{formatRubles(available)}</p>
        <p className="pocket-description">Свободные деньги с учётом планов</p>
      </section>

      <section className="pocket-panel pocket-balance" aria-labelledby="balance-title">
        <h2 id="balance-title" className="pocket-metric-label">Всего денег</h2>
        <p className="pocket-amount">{formatRubles(total)}</p>
        <dl className="pocket-breakdown">
          {breakdown.map(({ label, amount }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{formatRubles(amount)}</dd>
            </div>
          ))}
        </dl>
        <Button type="button" variant="preview" className="pocket-detail" disabled>
          Подробнее о деньгах
          <PocketIcon name="chevron" />
        </Button>
      </section>

      {purchaseCheckHref ? (
        <Link
          href={purchaseCheckHref}
          className="pocket-callout pocket-purchase transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          aria-labelledby="purchase-title"
        >
          {purchaseCallout}
        </Link>
      ) : (
        <section className="pocket-callout pocket-purchase" aria-labelledby="purchase-title">{purchaseCallout}</section>
      )}

      <section aria-labelledby="savings-title">
        <div className="pocket-section-heading">
          <h2 id="savings-title">Мои карманы</h2>
          <Button type="button" variant="preview" size="sm" disabled>
            Все <PocketIcon name="chevron" />
          </Button>
        </div>
        {personal ? (
          <p className="pocket-panel pocket-overview-empty">У тебя пока нет накопительных карманов.</p>
        ) : (
          <ul className="pocket-savings-grid">
            {budget.visiblePockets.map((pocket) => (
              <li key={pocket.id}><SavingsPocketCard {...pocket} /></li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="plans-title">
        <div className="pocket-section-heading">
          <h2 id="plans-title">Ближайшие планы</h2>
          <Button type="button" variant="preview" size="sm" disabled>
            Все планы <PocketIcon name="chevron" />
          </Button>
        </div>
        {personal ? (
          <p className="pocket-panel pocket-overview-empty">У тебя пока нет ближайших планов.</p>
        ) : (
          <ul className="pocket-panel pocket-plans">
            {budget.visiblePlans.map((plan) => (
              <li key={plan.title} className="pocket-plan">
                <span className={`pocket-icon-tile pocket-icon-tile--${plan.icon}`}>
                  <PocketIcon name={plan.icon} />
                </span>
                <div>
                  <h3>{plan.title}</h3>
                  <p className="pocket-description">{plan.description}</p>
                </div>
                <p className="pocket-plan-budget">Бюджет {formatRubles(plan.budget)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="pocket-callout pocket-advice" aria-labelledby="advice-title">
        <span className="pocket-icon-tile"><PocketIcon name="bulb" /></span>
        <div>
          <h2 id="advice-title">Совет Кармана</h2>
          <p className="pocket-description">
            {personal
              ? "Учитывай регулярные расходы, когда планируешь покупки."
              : "Впереди несколько праздников. Давай посмотрим, сколько получится отложить на подарки."}
          </p>
        </div>
      </section>
    </>
  );
}
