import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { PocketScheduleFields } from "@/components/pocket-fields";
import { PocketShell } from "@/components/pocket-shell";
import { accountAvailable } from "@/lib/budget";
import { formatRubles } from "@/lib/my-pocket";
import { requirePlanningRepository } from "@/lib/supabase/server";

const labels = { edit: "Редактировать карман", reserve: "Отложить деньги", release: "Освободить деньги" } as const;

export default async function PocketActionPage({ params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params;
  if (action !== "edit" && action !== "reserve" && action !== "release") notFound();
  const { accounts, pockets, allocations, schedules, today } = await (await requirePlanningRepository()).readSnapshot();
  const pocket = pockets.find((item) => item.id === id);
  if (!pocket) notFound();
  const base = "/pockets/" + id;
  const balances = accounts.map((account) => ({
    ...account,
    available: action === "release"
      ? allocations?.find((item) => item.account_id === account.id && item.pocket_id === id)?.saved_kopecks ?? 0
      : accountAvailable(account),
  })).filter((account) => account.available > 0);

  return (
    <PocketShell title={labels[action]} backHref={base} showWordmark={false} budgetPlanning>
      <section className="pocket-panel grid gap-ui-12 p-ui-16">
        {action === "edit" ? (
          <BudgetForm command={{ kind: "pocket", requestId: randomUUID(), pocketId: id }} label="Сохранить карман" successHref={base}>
            <input type="hidden" name="account" value={pocket.account_id} />
            <BudgetField name="title" label="Название цели" maxLength={80} defaultValue={pocket.title} />
            <BudgetField name="amount" label="Целевая сумма, ₽" inputMode="decimal" defaultValue={String(pocket.goal_kopecks / 100).replace(".", ",")} />
            <PocketScheduleFields today={today} schedule={schedules?.find((item) => item.pocket_id === id)} />
          </BudgetForm>
        ) : balances.length ? (
          <BudgetForm key={action} command={{ kind: "adjust", id }} label={labels[action]} successHref={base}>
            <input type="hidden" name="direction" value={action} />
            <input type="hidden" name="request" value={randomUUID()} />
            <BudgetField name="account" label="Счёт">
              <select name="account" required>
                {balances.map(({ id, name, available }) => <option value={id} key={id}>{name} · {formatRubles(available / 100)}</option>)}
              </select>
            </BudgetField>
            <BudgetField name="amount" label="Сумма, ₽" inputMode="decimal" />
            <p className="pocket-description">Общий баланс выбранного счёта сохранится.</p>
          </BudgetForm>
        ) : <p>{action === "release" ? "В кармане пока нет отложенных денег." : "На счетах сейчас нет свободных денег."}</p>}
      </section>
    </PocketShell>
  );
}
