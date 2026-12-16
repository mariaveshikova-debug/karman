import { PocketShell } from "@/components/pocket-shell";
import { ScreenState } from "@/components/screen-state";

export default function BudgetLoading() {
  return <PocketShell title="Бюджет" budgetPlanning><ScreenState kind="loading" title="Загружаем данные…" /></PocketShell>;
}
