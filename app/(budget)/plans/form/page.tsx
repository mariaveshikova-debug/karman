import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { PlanFields } from "@/components/plan-fields";
import { PocketShell } from "@/components/pocket-shell";
import { requirePlanningRepository } from "@/lib/supabase/server";

export default async function PlanFormPage({ searchParams }: {
  searchParams: Promise<{ edit?: string; pocket?: string; schedule?: string }>;
}) {
  const query = await searchParams;
  const snapshot = await (await requirePlanningRepository()).readSnapshot();
  const plan = snapshot.plans.find((item) => item.id === query.edit && item.status === "pending" && !item.schedule_id);
  const schedule = snapshot.schedules?.find((item) => item.id === query.schedule && item.kind === "expense");
  if (query.edit && !plan) notFound();
  if (query.schedule && !schedule) notFound();

  if (schedule) return (
    <PocketShell title="График расходов" backHref="/plans" currentSection="plans" budgetPlanning showWordmark={false}>
      <section className="pocket-panel grid gap-ui-16 p-ui-16">
        <p>Повторяется каждый месяц.</p>
        <BudgetForm command={{ kind: "expense-schedule", requestId: randomUUID(), scheduleId: schedule.id }}
          label="Сохранить график" successHref="/plans">
          <BudgetField name="title" label="Название" maxLength={80} defaultValue={schedule.title} />
          <BudgetField name="amount" label="Сумма, ₽" inputMode="decimal" defaultValue={String(schedule.amount_kopecks / 100).replace(".", ",")} />
          <BudgetField name="date" label="Дата первого платежа" type="date" min={schedule.starts_on < snapshot.today ? schedule.starts_on : snapshot.today}
            defaultValue={schedule.starts_on} />
        </BudgetForm>
        <details>
          <summary className="cursor-pointer">Отключить график</summary>
          <p className="pocket-description my-ui-8">Выполненные платежи останутся в истории.</p>
          <BudgetForm command={{ kind: "expense-schedule", requestId: randomUUID(), scheduleId: schedule.id }}
            label="Подтвердить отключение" successHref="/plans" secondary>
            <input type="hidden" name="remove" value="yes" />
          </BudgetForm>
        </details>
      </section>
    </PocketShell>
  );

  return (
    <PocketShell title={plan ? "Редактировать план" : "Новый план"} backHref="/plans" currentSection="plans" budgetPlanning showWordmark={false}>
      <section className="pocket-panel p-ui-16">
        <BudgetForm key={plan?.id ?? "new"} command={{ kind: "plan", requestId: randomUUID(), planId: plan?.id }}
          label="Сохранить план" successHref="/plans">
          <PlanFields today={snapshot.today} pockets={snapshot.pockets} plan={plan} preselectedPocket={query.pocket} />
        </BudgetForm>
      </section>
    </PocketShell>
  );
}
