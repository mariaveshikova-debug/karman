import { randomUUID } from "node:crypto";
import Link from "next/link";
import { BudgetField, BudgetForm } from "@/components/budget-form";
import { BudgetAmount, BudgetBreakdown } from "@/components/budget-summary";
import { PocketShell } from "@/components/pocket-shell";
import { Button } from "@/components/ui/button";
import { accountAvailable } from "@/lib/budget";
import { requirePlanningRepository } from "@/lib/supabase/server";

export const metadata = { title: "Счета и кошельки — Карман" };

export default async function AccountsPage() {
  const repository = await requirePlanningRepository();
  const { accounts } = await repository.readSnapshot();
  return (
    <PocketShell title="Счета и кошельки" currentSection="accounts" budgetPlanning>
      {accounts.length > 0 && (
        <ul className="grid gap-ui-12">
          {accounts.map((account) => (
            <li className="pocket-panel p-ui-16" key={account.id}>
              <h2 className="pocket-metric-label break-words">{account.name}</h2>
              <p className="pocket-amount"><BudgetAmount amount={account.balance_kopecks} /></p>
              <BudgetBreakdown rows={[
                ["В накоплениях", <BudgetAmount amount={account.saved_kopecks} />],
                ["Зарезервировано", <BudgetAmount amount={account.reserved_kopecks} />],
                ["Свободно", <BudgetAmount amount={accountAvailable(account)} />],
              ]} />
            </li>
          ))}
        </ul>
      )}
      <section className="pocket-panel grid gap-ui-16 p-ui-16" aria-labelledby="new-account">
        <h2 id="new-account" className="text-pocket-heading font-bold">Добавить счёт</h2>
        {!accounts.length && <p className="pocket-description">Укажите фактический остаток, чтобы начать планировать бюджет.</p>}
        <BudgetForm command={{ kind: "account", requestId: randomUUID() }} label="Добавить счёт" successHref="/accounts">
          <BudgetField name="title" label="Название счёта" maxLength={80} />
          <BudgetField name="amount" label="Начальный остаток, ₽" inputMode="decimal" placeholder="0" />
        </BudgetForm>
      </section>
      <Button asChild variant="secondary"><Link href="/plans/income">Настроить регулярные поступления</Link></Button>
    </PocketShell>
  );
}
