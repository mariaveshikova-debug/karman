import Link from "next/link";
import { BudgetAmount } from "@/components/budget-summary";
import { PocketIcon } from "@/components/pocket-icon";
import { PocketShell } from "@/components/pocket-shell";
import { SavingsProgress } from "@/components/savings-progress";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import { requirePlanningRepository } from "@/lib/supabase/server";

export const metadata = { title: "Мои карманы — Карман" };

export default async function PocketsPage() {
  const repository = await requirePlanningRepository();
  const { accounts, pockets } = await repository.readSnapshot();
  return (
    <PocketShell title="Мои карманы" backHref="/" budgetPlanning showWordmark={false}>
      {pockets.length > 0 && (
        <ul className="grid gap-ui-12">
          {pockets.map((pocket) => (
            <li key={pocket.id}>
              <Link className="pocket-callout hover:bg-muted break-words" href={`/pockets/${pocket.id}`}>
                <span className="pocket-icon-tile"><PocketIcon name="piggy" /></span>
                <div>
                  <h2>{pocket.title}</h2>
                  <p className="pocket-description"><BudgetAmount amount={pocket.saved_kopecks} /> из <BudgetAmount amount={pocket.goal_kopecks} /></p>
                  <SavingsProgress title={pocket.title} saved={pocket.saved_kopecks} goal={pocket.goal_kopecks} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {accounts.length > 0 ? (
        <Button asChild><Link href="/pockets/new"><PocketIcon name="plus" />Создать карман</Link></Button>
      ) : (
        <ScreenState kind="empty" title="Сначала добавьте счёт">
          <Button asChild><Link href="/accounts">Добавить счёт</Link></Button>
        </ScreenState>
      )}
    </PocketShell>
  );
}
