import type { ReactNode } from "react";
import { PocketIcon } from "@/components/pocket-icon";

interface ScreenStateProps {
  kind: "loading" | "empty" | "error";
  title: string;
  description?: string;
  children?: ReactNode;
}

export function ScreenState({ kind, title, description, children }: ScreenStateProps) {
  return (
    <section className="pocket-panel pocket-state" data-kind={kind}>
      <div className="pocket-state-content" role={kind === "loading" ? "status" : undefined}>
        <span className="pocket-icon-tile pocket-state-icon" aria-hidden="true">
          {kind === "loading" && <span className="pocket-state-spinner" />}
          {kind === "empty" && <PocketIcon name="wallet" />}
          {kind === "error" && "!"}
        </span>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </section>
  );
}
