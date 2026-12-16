import { randomUUID } from "node:crypto";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { PocketShell } from "@/components/pocket-shell";
import { requirePlanningRepository } from "@/lib/supabase/server";

export default async function IncomeSchedulePage() {
  const { schedules, today } = await (await requirePlanningRepository()).readSnapshot();
  const schedule = schedules?.find((item) => item.kind === "income");
  return (
    <PocketShell title="Регулярные поступления" backHref="/plans" currentSection="plans" budgetPlanning showWordmark={false}>
      <section className="pocket-panel grid gap-ui-12 p-ui-16">
        <p className="pocket-description">Укажите ожидаемую сумму за одно поступление. Баланс изменится после подтверждения в «Планах».</p>
        <BudgetForm command={{ kind: "income-schedule", requestId: randomUUID() }} label="Сохранить график" successHref="/plans">
          <BudgetField name="title" label="Название" maxLength={80} placeholder="Зарплата" defaultValue={schedule?.title} />
          <BudgetField name="amount" label="Сумма одного поступления, ₽" inputMode="decimal"
            defaultValue={schedule ? String(schedule.amount_kopecks / 100).replace(".", ",") : ""} />
          <BudgetField name="date" label="Дата первого поступления" type="date" defaultValue={schedule?.starts_on ?? today}
            min={schedule && schedule.starts_on < today ? schedule.starts_on : today} />
          <BudgetField name="second" label="Второй день месяца (необязательно)" type="number" min={1} max={31} required={false} defaultValue={schedule?.second_day ?? ""} />
          <p className="pocket-description">Если в месяце нет выбранного числа, план появится на последний день месяца.</p>
        </BudgetForm>
        {schedule && (
          <details className="grid gap-ui-8">
            <summary className="cursor-pointer">Отключить график</summary>
            <p className="pocket-description">Неисполненные планы графика будут удалены.</p>
            <BudgetForm command={{ kind: "income-schedule", requestId: randomUUID() }} label="Подтвердить отключение" successHref="/plans" secondary>
              <input type="hidden" name="remove" value="yes" />
            </BudgetForm>
          </details>
        )}
      </section>
    </PocketShell>
  );
}
