import { ScreenState } from "@/components/screen-state";
import type { ReactNode } from "react";

export function AdviceStatus({ kind, children }: { kind: "loading" | "error" | "timeout"; children?: ReactNode }) {
  if (kind === "loading") return <ScreenState kind="loading" title="Готовим совет…" />;
  return (
    <ScreenState kind="error" title={kind === "timeout" ? "Совет занял больше времени, чем ожидалось" : "Не удалось получить совет"}
      description="Результат проверки покупки по-прежнему доступен.">
      {children}
    </ScreenState>
  );
}
