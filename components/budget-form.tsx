"use client";

import { cloneElement, startTransition, useActionState, useId, useState, type ReactElement, type ReactNode } from "react";
import { saveBudgetChange } from "@/app/(budget)/actions";
import styles from "@/app/expenses/new/expense-form.module.css";
import type { BudgetCommand } from "@/lib/supabase/budget-repository";
import { Button } from "@/components/ui/button";

export function BudgetForm({
  command, label, successHref, children, secondary,
}: {
  command: BudgetCommand; label: string; successHref: string; children: ReactNode; secondary?: boolean;
}) {
  const [submission] = useState(command);
  const [state, action, pending] = useActionState(saveBudgetChange.bind(null, submission), {});
  if (state.success) {
    return (
      <div className={styles.form}>
        <p role="status">Изменения сохранены.</p>
        <Button variant="secondary" asChild><a href={successHref}>Готово</a></Button>
      </div>
    );
  }
  return (
    <form action={action} className={styles.form} aria-busy={pending} onSubmit={(event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      startTransition(() => action(data));
    }}>
      <fieldset className={styles.form} disabled={pending}>
        {children}
        {state.error && <p role="alert" className={styles.submitError}>{state.error}</p>}
        <Button variant={secondary ? "secondary" : "default"} type="submit">
          {pending ? "Сохраняем…" : label}
        </Button>
      </fieldset>
    </form>
  );
}

export function BudgetField({ name, label, children, ...input }: {
  name: string; label: string; children?: ReactElement<{ id?: string }>;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children ? cloneElement(children, { id }) : <input name={name} required {...input} id={id} />}
    </div>
  );
}
