import { randomUUID } from "node:crypto";
import Link from "next/link";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { PocketScheduleFields } from "@/components/pocket-fields";
import { PocketShell } from "@/components/pocket-shell";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { requirePlanningRepository } from "@/lib/supabase/server";

export default async function NewPocketPage() {
  const { accounts, today } = await (await requirePlanningRepository()).readSnapshot();
  return (
    <PocketShell title="Создать карман" backHref="/pockets" showWordmark={false} budgetPlanning>
      {accounts.length ? (
        <section className="pocket-panel p-ui-16">
          <BudgetForm command={{ kind: "pocket", requestId: randomUUID() }} label="Создать карман" successHref="/pockets">
            <BudgetField name="title" label="Название цели" placeholder="Например, на поездку" maxLength={80} />
            <BudgetField name="amount" label="Целевая сумма, ₽" inputMode="decimal" />
            <BudgetField name="account" label="Счёт">
              <select name="account" required>{accounts.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
            </BudgetField>
            <PocketScheduleFields today={today} />
          </BudgetForm>
        </section>
      ) : <ScreenState kind="empty" title="Сначала добавьте счёт"><Button asChild><Link href="/accounts">Добавить счёт</Link></Button></ScreenState>}
    </PocketShell>
  );
}
