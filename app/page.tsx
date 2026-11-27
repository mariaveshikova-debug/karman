import type { Metadata } from "next";
import Image from "next/image";
import { PocketIcon } from "@/components/pocket-icon";
import { PocketNavigation } from "@/components/pocket-navigation";
import { SavingsPocketCard } from "@/components/savings-pocket-card";
import { Button } from "@/components/ui/button";
import { pocketDemo } from "@/lib/my-pocket-demo";
import { calculatePocketOverview, formatRubles } from "@/lib/my-pocket";
import "./my-pocket.css";

export const metadata: Metadata = {
  title: "Мой карман — Карман",
  description: "Доступные деньги, накопительные карманы и ближайшие планы",
};

export default function Home() {
  const { total, saved, reserved, available } = calculatePocketOverview(pocketDemo);
  const breakdown = [
    { label: "В накопительных карманах", amount: saved },
    { label: "Запланированные расходы", amount: reserved },
    { label: "Свободно", amount: available },
  ];

  return (
    <div className="pocket-shell">
      <main className="pocket-main">
        <header className="pocket-header">
          <div>
            <p className="pocket-wordmark">Карман</p>
            <h1>Мой карман</h1>
          </div>
          <Image src="/assets/brand/karman.svg" width={48} height={48} alt="" />
        </header>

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

        <section className="pocket-callout pocket-purchase" aria-labelledby="purchase-title">
          <span className="pocket-icon-tile"><PocketIcon name="cart" /></span>
          <div>
            <h2 id="purchase-title">По карману ли покупка?</h2>
            <p className="pocket-description">Проверь, можно ли купить без вреда бюджету</p>
          </div>
          <PocketIcon name="chevron" />
        </section>

        <section aria-labelledby="savings-title">
          <div className="pocket-section-heading">
            <h2 id="savings-title">Мои карманы</h2>
            <Button type="button" variant="preview" size="sm" disabled>
              Все <PocketIcon name="chevron" />
            </Button>
          </div>
          <ul className="pocket-savings-grid">
            {pocketDemo.visiblePockets.map((pocket) => (
              <li key={pocket.id}><SavingsPocketCard {...pocket} /></li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="plans-title">
          <div className="pocket-section-heading">
            <h2 id="plans-title">Ближайшие планы</h2>
            <Button type="button" variant="preview" size="sm" disabled>
              Все планы <PocketIcon name="chevron" />
            </Button>
          </div>
          <ul className="pocket-panel pocket-plans">
            {pocketDemo.visiblePlans.map((plan) => (
              <li key={plan.title} className="pocket-plan">
                <span className={`pocket-icon-tile pocket-icon-tile--${plan.icon}`}>
                  <PocketIcon name={plan.icon} />
                </span>
                <div>
                  <h3>{plan.title}</h3>
                  <p className="pocket-description">{plan.description}</p>
                </div>
                <p className="pocket-plan-budget">Бюджет {formatRubles(plan.budget)}</p>
                <PocketIcon name="chevron" />
              </li>
            ))}
          </ul>
        </section>

        <section className="pocket-callout pocket-advice" aria-labelledby="advice-title">
          <span className="pocket-icon-tile"><PocketIcon name="bulb" /></span>
          <div>
            <h2 id="advice-title">Совет Кармана</h2>
            <p className="pocket-description">
              Впереди несколько праздников. Давай посмотрим, сколько получится отложить на подарки.
            </p>
          </div>
          <PocketIcon name="chevron" />
        </section>
      </main>
      <PocketNavigation />
    </div>
  );
}
