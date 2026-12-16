"use client";

import { useState } from "react";
import { BudgetField } from "@/components/budget-form";
import { ScheduleSwitch } from "@/components/schedule-switch";
import { planKindLabels, type BudgetPlan, type BudgetSnapshot, type PlanKind } from "@/lib/budget";

export function PlanFields({
  today, pockets, plan, preselectedPocket,
}: Pick<BudgetSnapshot, "today" | "pockets"> & { plan?: BudgetPlan; preselectedPocket?: string }) {
  const initialPocket = pockets.find((pocket) => pocket.id === preselectedPocket);
  const [kind, setKind] = useState<PlanKind>(plan?.kind ?? (initialPocket ? "savings" : "expense"));
  const [recurring, setRecurring] = useState(false);
  return (
    <>
      {plan?.reserve_now ? (
        <><input type="hidden" name="kind" value="expense" /><p>Расход · деньги зарезервированы</p></>
      ) : (
        <BudgetField name="kind" label="Тип плана">
          <select name="kind" value={kind} onChange={(event) => setKind(event.target.value as PlanKind)}>
            {Object.entries(planKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </BudgetField>
      )}
      <BudgetField name="title" label="Название" defaultValue={plan?.title} maxLength={80} />
      <BudgetField name="amount" label="Сумма, ₽" inputMode="decimal" defaultValue={plan ? String(plan.amount_kopecks / 100).replace(".", ",") : undefined} />
      <BudgetField name="date" label="Дата" type="date" min={today} defaultValue={plan && plan.due_on >= today ? plan.due_on : today} />
      {kind === "expense" && !plan?.reserve_now && (
        <ScheduleSwitch name="repeatMonthly" label="Повторять каждый месяц" checked={recurring} onChange={setRecurring} />
      )}
      {kind === "savings" && (
        <BudgetField name="pocket" label="Карман">
          <select name="pocket" defaultValue={plan?.pocket_id ?? initialPocket?.id ?? ""} required>
            <option value="">Выберите карман</option>
            {pockets.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
          </select>
        </BudgetField>
      )}
    </>
  );
}
