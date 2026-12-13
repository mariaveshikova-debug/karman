import type { Metadata } from "next";
import { ExpenseForm, ExpenseReceipt } from "@/components/expense-form";
import { PocketShell } from "@/components/pocket-shell";
import { getPocketBudget } from "@/lib/my-pocket-demo";
import { calculateOverviewAfterExpenses } from "@/lib/my-pocket";
import { expenseExample } from "@/lib/operations-demo";

export const metadata: Metadata = {
  title: "Записать расход — Карман",
  description: "Запись повседневных расходов и обновление бюджета",
};

export default async function NewExpensePage({ searchParams }: PageProps<"/expenses/new">) {
  const { submit } = await searchParams;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });

  return (
    <PocketShell title="Записать расход" currentSection="expense">
      {submit === "success" ? (
        <ExpenseReceipt
          expense={expenseExample}
          available={calculateOverviewAfterExpenses(getPocketBudget(null), expenseExample.amountKopecks).available}
          historyHref="/history?state=success"
        />
      ) : (
        <ExpenseForm key={submit === "error" ? "error" : "form"} today={today} showSubmitError={submit === "error"} />
      )}
    </PocketShell>
  );
}
