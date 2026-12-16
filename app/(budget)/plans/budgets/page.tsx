import { randomUUID } from "node:crypto";
import Link from "next/link";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { BudgetAmount } from "@/components/budget-summary";
import { ConfirmDeletion } from "@/components/confirm-deletion";
import { PlanningTabs } from "@/components/planning-tabs";
import { PocketIcon } from "@/components/pocket-icon";
import { PocketShell } from "@/components/pocket-shell";
import { SavingsProgress } from "@/components/savings-progress";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { categoryLimitUsage, type CategoryLimit } from "@/lib/budget";
import { requirePlanningRepository } from "@/lib/supabase/server";
import { deleteBudgetLimit } from "../../actions";

export default async function CategoryBudgetsPage({ searchParams }: { searchParams: Promise<{ edit?: string; add?: string }> }) {
  const repository = await requirePlanningRepository();
  const [{ limits = [] }, categories, query] = await Promise.all([
    repository.readSnapshot(), repository.readCategories(), searchParams,
  ]);
  const selected = limits.find(({ id }) => id === query.edit);
  const available = categories.filter((category) => category.is_active &&
    (category.id === selected?.category_id || !limits.some((item) => item.category_id === category.id)));
  return (
    <PocketShell title="Планирование" currentSection="plans" budgetPlanning showWordmark={false} backHref="/">
      <PlanningTabs active="budgets" />
      {query.add === "1" || selected ? (
        <section className="pocket-panel grid gap-ui-12 p-ui-16">
          <h2 className="text-pocket-heading font-bold">{selected ? "Редактировать бюджет" : "Новый бюджет"}</h2>
          {available.length ? (
            <BudgetForm key={selected?.id ?? "new"} command={{ kind: "limit", requestId: randomUUID(), limitId: selected?.id }}
              label="Сохранить бюджет" successHref="/plans/budgets">
              <BudgetField name="category" label="Категория">
                <select name="category" required defaultValue={selected?.category_id ?? ""}>
                  <option value="">Выберите категорию</option>
                  {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </BudgetField>
              <BudgetField name="amount" label="Лимит на месяц, ₽" inputMode="decimal"
                defaultValue={selected ? String(selected.limit_kopecks / 100).replace(".", ",") : ""} />
            </BudgetForm>
          ) : <p className="pocket-description">Нет свободных активных категорий.</p>}
          <Button asChild variant="ghost"><Link href="/plans/budgets">Вернуться к бюджетам</Link></Button>
        </section>
      ) : (
        <>
          {limits.length ? <ul className="grid gap-ui-12">{limits.map((limit) => <LimitCard key={limit.id} limit={limit} />)}</ul> : (
            <ScreenState kind="empty" title="Бюджетов пока нет" description="Задайте месячный лимит для категории и следите за расходами." />
          )}
          <Button asChild className="mt-auto"><Link href="/plans/budgets?add=1">Добавить бюджет</Link></Button>
        </>
      )}
    </PocketShell>
  );
}

function LimitCard({ limit }: { limit: CategoryLimit }) {
  const usage = categoryLimitUsage(limit);
  return (
    <li className="pocket-panel grid gap-ui-8 p-ui-16">
      <div className="flex items-center justify-between gap-ui-8">
        <div className="flex min-w-0 items-center gap-ui-4">
          <h2 className="text-pocket-heading font-bold break-words">{limit.category}</h2>
          <Link className="pocket-icon-action shrink-0" href={"/plans/budgets?edit=" + limit.id}
            aria-label={`Редактировать бюджет «${limit.category}»`}><PocketIcon name="pencil" /></Link>
        </div>
        <ConfirmDeletion label={`Удалить бюджет «${limit.category}»`} title="Удалить бюджет?"
          name={limit.category} description="Записи о расходах сохранятся."
          confirm="Удалить бюджет" action={deleteBudgetLimit.bind(null, limit.id, randomUUID())} />
      </div>
      <p>Потрачено <BudgetAmount amount={limit.spent_kopecks} /> из <BudgetAmount amount={limit.limit_kopecks} /></p>
      <SavingsProgress title={limit.category} label={"Использование лимита: " + limit.category} saved={limit.spent_kopecks} goal={limit.limit_kopecks} />
      {usage.status === "exceeded" ? <p className="text-danger">Лимит превышен на <BudgetAmount amount={-usage.remaining} /></p>
        : usage.remaining === 0 ? <p className="text-danger">Лимит исчерпан.</p>
          : <p className="pocket-description">{usage.status === "near" ? "Лимит почти исчерпан. " : ""}Осталось <BudgetAmount amount={usage.remaining} /></p>}
    </li>
  );
}
