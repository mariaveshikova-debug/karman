"use client";

import { useState } from "react";
import { BudgetField } from "@/components/budget-form";
import { ScheduleSwitch } from "@/components/schedule-switch";
import type { BudgetSchedule } from "@/lib/budget";

export function PocketScheduleFields({ schedule, today }: { schedule?: BudgetSchedule; today: string }) {
  const [enabled, setEnabled] = useState(Boolean(schedule));
  return (
    <>
      <ScheduleSwitch name="hasSchedule" label="Добавить график пополнений" checked={enabled} onChange={setEnabled} />
      {enabled && (
        <>
          <BudgetField name="scheduleAmount" label="Сумма пополнения, ₽" inputMode="decimal"
            defaultValue={schedule ? String(schedule.amount_kopecks / 100).replace(".", ",") : ""} />
          <BudgetField name="cadence" label="Периодичность">
            <select name="cadence" defaultValue={schedule?.cadence ?? "monthly"}>
              <option value="weekly">Раз в неделю</option>
              <option value="monthly">Раз в месяц</option>
            </select>
          </BudgetField>
          <BudgetField name="scheduleDate" label="Дата первого пополнения" type="date" defaultValue={schedule?.starts_on ?? today}
            min={schedule && schedule.starts_on < today ? schedule.starts_on : today} />
          <p className="pocket-description">График создаёт планы. Деньги откладываются после подтверждения пополнения.</p>
        </>
      )}
    </>
  );
}
