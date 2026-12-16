import Link from "next/link";
import { redirect } from "next/navigation";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { BudgetAmount } from "@/components/budget-summary";
import { PocketIcon } from "@/components/pocket-icon";
import { PocketShell } from "@/components/pocket-shell";
import { PlanningTabs } from "@/components/planning-tabs";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { displayBudgetDate, planKindLabels, visiblePlanGroups, type BudgetPlan, type BudgetAccount } from "@/lib/budget";
import { requirePlanningRepository } from "@/lib/supabase/server";

export const metadata = { title: "Планирование — Карман" };

const filters = [
  ["all", "Все"], ["expense", "Расходы"], ["income", "Поступления"], ["savings", "Пополнения"],
] as const;
const icons = { expense: "wallet", income: "calendar", savings: "piggy" } as const;

export default async function PlansPage({ searchParams }: {
  searchParams: Promise<{ type?: string; plan?: string; new?: string; edit?: string; pocket?: string }>;
}) {
  const query = await searchParams;
  if (query.edit) redirect("/plans/form?edit=" + encodeURIComponent(query.edit));
  if (query.new === "1") redirect(query.pocket ? "/plans/form?pocket=" + encodeURIComponent(query.pocket) : "/plans/form");
  const repository = await requirePlanningRepository();
  const snapshot = await repository.readSnapshot();
  const categories = await repository.readCategories();
  const filter = filters.find(([value]) => query.type === value)?.[0] ?? "all";
  const visible = snapshot.plans.filter((plan) => filter === "all" || plan.kind === filter);
  const { upcoming, later } = visiblePlanGroups(visible, snapshot.today, query.plan);
  function list(plans: BudgetPlan[]) {
    return (
      <ul className="pocket-panel divide-y divide-line px-ui-12">
        {plans.map((plan) => (
          <li key={plan.id}>
            <PlanCard plan={plan} today={snapshot.today} accounts={snapshot.accounts} categories={categories}
              scheduleHref={plan.pocket_id ? "/pockets/" + plan.pocket_id + "/edit"
                : plan.kind === "expense" ? "/plans/form?schedule=" + plan.schedule_id : "/plans/income"}
              open={query.plan === plan.id} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <PocketShell title="Планирование" currentSection="plans" budgetPlanning showWordmark={false} backHref="/">
      <PlanningTabs active="plans" />
      <nav className="flex flex-wrap gap-ui-8" aria-label="Виды планов">
        {filters.map(([value, label]) => (
          <Button key={value} asChild size="sm" variant={filter === value ? "secondary" : "ghost"}>
            <Link href={value === "all" ? "/plans" : "/plans?type=" + value} aria-current={filter === value ? "true" : undefined}>{label}</Link>
          </Button>
        ))}
      </nav>
      {upcoming.length > 0 && list(upcoming)}
      {later.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded-control p-ui-12 font-semibold focus-visible:outline-2 outline-primary">Планы на более поздние даты</summary>
          {list(later)}
        </details>
      )}
      {upcoming.length === 0 && later.length === 0 && (
        <ScreenState kind="empty" title={filter === "all" ? "Планов пока нет" : "Планов этого типа пока нет"}
          description={filter === "all" ? "Добавьте событие, чтобы учесть его в прогнозе." : undefined}>
          {filter !== "all" && <Button asChild variant="secondary"><Link href="/plans">Показать все планы</Link></Button>}
        </ScreenState>
      )}
      <Button asChild className="mt-auto"><Link href="/plans/form">Добавить план</Link></Button>
    </PocketShell>
  );
}

type Category = { id: string; name: string; is_active: boolean };

function PlanCard({ plan, today, accounts, categories, scheduleHref, open }: {
  plan: BudgetPlan; today: string; accounts: BudgetAccount[]; categories: Category[]; scheduleHref: string; open: boolean;
}) {
  const pending = plan.status === "pending";
  return (
    <details open={open} name="budget-plan">
      <summary className="grid cursor-pointer list-none grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-ui-8 py-ui-12 rounded-control focus-visible:outline-2 outline-primary">
        <span className="pocket-icon-tile"><PocketIcon name={icons[plan.kind]} /></span>
        <span className="min-w-0 break-words">
          <strong>{plan.title}</strong>
          <span className="block text-caption text-secondary">{displayBudgetDate(plan.due_on)} · {planKindLabels[plan.kind]}</span>
          {pending && plan.due_on < today && <span className="block text-caption text-danger">Просрочен</span>}
          {!pending && <span className="block text-caption">{plan.status === "completed" ? "Выполнен" : "Отменён"}</span>}
        </span>
        <strong className="text-caption">{pending && plan.kind === "income" && "≈ "}<BudgetAmount amount={plan.actual_kopecks ?? plan.amount_kopecks} /></strong>
        <PocketIcon name="chevron" />
      </summary>
      <div className="grid gap-ui-8 pb-ui-12">
        {pending && (
          <>
            {plan.reserve_now && <p className="pocket-description">Деньги зарезервированы · {accounts.find(({ id }) => id === plan.account_id)?.name}</p>}
            <Button asChild variant="ghost"><Link href={plan.schedule_id ? scheduleHref : "/plans/form?edit=" + plan.id}>{plan.schedule_id ? "Изменить график" : "Редактировать план"}</Link></Button>
            {accounts.length ? (
              <BudgetForm command={{ kind: "plan-status", id: plan.id }} label={plan.kind === "income" ? "Подтвердить поступление" : "Отметить выполненным"} successHref="/plans" secondary>
                <input type="hidden" name="change" value="complete" />
                {!plan.reserve_now && (
                  <BudgetField name="account" label="Счёт">
                    <select name="account" defaultValue={plan.account_id ?? ""} required>
                      <option value="">Выберите счёт</option>
                      {accounts.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  </BudgetField>
                )}
                {plan.kind === "expense" && (
                  <BudgetField name="category" label="Категория">
                    <select name="category" defaultValue={plan.category_id ?? ""} required>
                      <option value="">Выберите категорию</option>
                      {categories.filter((category) => category.is_active).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  </BudgetField>
                )}
                {plan.kind === "income" && <BudgetField name="actual" label="Фактически поступило, ₽" inputMode="decimal"
                  defaultValue={String(plan.amount_kopecks / 100).replace(".", ",")} />}
              </BudgetForm>
            ) : <Button asChild variant="secondary"><Link href="/accounts">Добавить счёт</Link></Button>}
            <BudgetForm command={{ kind: "plan-status", id: plan.id }} label="Отменить план" successHref="/plans" secondary>
              <input type="hidden" name="change" value="cancel" />
            </BudgetForm>
          </>
        )}
        {plan.status === "completed" && (
          <BudgetForm command={{ kind: "plan-status", id: plan.id }} label="Отменить исполнение" successHref="/plans" secondary>
            <input type="hidden" name="change" value="undo" />
          </BudgetForm>
        )}
      </div>
    </details>
  );
}
