import type { Metadata } from "next";
import { ExpenseForm, ExpenseReceipt } from "@/components/expense-form";
import { PocketShell } from "@/components/pocket-shell";
import { getPocketBudget } from "@/lib/my-pocket-demo";
import { calculateOverviewAfterExpenses } from "@/lib/my-pocket";
import { expenseExample } from "@/lib/operations-demo";
import { formatExpenseDate, type ExpenseOperation } from "@/lib/operations";
import { getSupabaseConfig, isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { spendableBudget } from "@/lib/supabase/budget-repository";
import { sumKopecks } from "@/lib/budget";
import type { ExpenseCatalog } from "@/lib/supabase/expense-repository";
import { requireBudgetRepository, requireExpenseRepository } from "@/lib/supabase/server";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { persistExpense } from "../actions";

export const metadata: Metadata = {
  title: "Записать расход — Карман",
  description: "Запись повседневных расходов и обновление бюджета",
};

export default async function NewExpensePage({ searchParams }: PageProps<"/expenses/new">) {
  const { submit, edit } = await searchParams;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });

  if (getSupabaseConfig() && submit !== "success" && submit !== "error") {
    const repository = await requireExpenseRepository();
    const planning = isBudgetPlanningEnabled();
    const budgetRepository = planning ? await requireBudgetRepository() : null;
    const editId = typeof edit === "string" ? edit : null;
    const data = await Promise.all([
      repository.readCatalog().then(async (catalog) => {
        if (budgetRepository) return { catalog, ...spendableBudget(await budgetRepository.readSnapshot()) };
        const balances = await repository.readAccountBalances(catalog.accounts);
        return { catalog, balances, totalKopecks: Object.values(balances).reduce(sumKopecks, 0) };
      }),
      editId ? repository.read(editId) : null,
    ]).catch(() => null);
    return (
      <PocketShell title={editId ? "Редактировать расход" : "Записать расход"} currentSection="expense" budgetPlanning={planning}>
        {!data ? (
          <ScreenState kind="error" title="Не удалось загрузить данные">
            <Button asChild><Link href={editId ? `/expenses/new?edit=${encodeURIComponent(editId)}` : "/expenses/new"}>Повторить</Link></Button>
          </ScreenState>
        ) : editId && !data[1] ? (
          <ScreenState kind="empty" title="Расход недоступен">
            <Button asChild><Link href="/history">К истории</Link></Button>
          </ScreenState>
        ) : data[0].catalog.accounts.length === 0 ? (
          <ScreenState kind="empty" title="Пока нет счетов">
            <Button asChild><Link href={planning ? "/accounts" : "/"}>{planning ? "Добавить счёт" : "На главную"}</Link></Button>
          </ScreenState>
        ) : <LiveExpenseForm data={data} editId={editId} today={today} />}
      </PocketShell>
    );
  }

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

function LiveExpenseForm({
  data: [{ catalog, balances, totalKopecks }, expense], editId, today,
}: {
  data: [
    { catalog: ExpenseCatalog; balances: Record<string, number>; totalKopecks: number },
    ExpenseOperation<string, string> | null,
  ];
  editId: string | null;
  today: string;
}) {
  const previous = expense ? {
    expense,
    fields: {
      amount: String(expense.amountKopecks / 100).replace(".", ","),
      title: expense.title,
      account: expense.accountId,
      category: expense.categoryId,
      date: formatExpenseDate(expense.date),
      comment: expense.comment,
    },
  } : undefined;
  return (
    <ExpenseForm key={editId ?? "live"} today={today} showSubmitError={false} live={{
      accounts: Object.fromEntries(catalog.accounts.map((account) => [account.id, account.name])),
      categories: Object.fromEntries(catalog.categories
        .filter((category) => category.is_active || category.id === expense?.categoryId)
        .map((category) => [category.id, category.name])),
      balances,
      totalKopecks,
      previous,
      persist: persistExpense.bind(null, editId),
    }} />
  );
}
