"use client";

import { PocketShell } from "@/components/pocket-shell";
import { ScreenState } from "@/components/screen-state";
import { Button } from "@/components/ui/button";

export default function BudgetError({ reset }: { reset: () => void }) {
  return (
    <PocketShell title="Бюджет" budgetPlanning>
      <ScreenState kind="error" title="Не удалось загрузить данные">
        <Button type="button" onClick={reset}>Повторить</Button>
      </ScreenState>
    </PocketShell>
  );
}
