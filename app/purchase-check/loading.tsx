import { PocketShell } from "@/components/pocket-shell";
import { ScreenState } from "@/components/screen-state";
import { isBudgetPlanningEnabled } from "@/lib/supabase/config";

export default function LoadingPurchaseCheck() {
  return (
    <PocketShell title="По карману ли покупка?" backHref="/" budgetPlanning={isBudgetPlanningEnabled()}>
      <ScreenState kind="loading" title="Загружаем доступную сумму…" />
    </PocketShell>
  );
}
