"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import styles from "@/app/expenses/new/expense-form.module.css";
import { PocketIcon } from "@/components/pocket-icon";
import { Button } from "@/components/ui/button";
import { readInitialBalance } from "@/lib/initial-balance";
import { calculateOverviewAfterExpenses, formatRubles } from "@/lib/my-pocket";
import { getPocketBudget } from "@/lib/my-pocket-demo";
import { expenseExampleFields } from "@/lib/operations-demo";
import {
  expenseAccounts,
  expenseCategories,
  formatExpenseDate,
  getRecordedExpenseTotal,
  saveExpense,
  validateExpense,
  type ExpenseDraft,
  type ExpenseErrors,
  type ExpenseField,
  type ExpenseFields,
  type ExpenseOperation,
} from "@/lib/operations";

interface ReceiptProps {
  expense: ExpenseOperation;
  available: number;
  historyHref?: string;
}

export function ExpenseReceipt({ expense, available, historyHref = "/history" }: ReceiptProps) {
  const heading = useId();
  return (
    <section className={styles.receipt} aria-labelledby={heading}>
      <div className={styles.confirmation} role="status">
        <h2 id={heading}>
          <span className="pocket-status-success"><PocketIcon name="check" /></span>
          Расход сохранён
        </h2>
        <p>{expense.title}</p>
      </div>
      <dl className={styles.receiptDetails}>
        <div className={`pocket-panel ${styles.receiptAmount}`}>
          <dt>Сумма расхода</dt>
          <dd>{formatRubles(expense.amountKopecks / 100)}</dd>
        </div>
        <div className={`pocket-panel ${styles.receiptRow}`}>
          <dt>Оплачено со счёта</dt>
          <dd>{expenseAccounts[expense.accountId]}</dd>
        </div>
        <div className={`pocket-panel ${styles.receiptRow}`}>
          <dt>Можно потратить</dt>
          <dd>{formatRubles(available)}</dd>
        </div>
      </dl>
      <Button asChild size="lg">
        <Link href={historyHref}>Посмотреть историю</Link>
      </Button>
      <Button asChild size="lg" variant="secondary">
        <Link href="/">На главную</Link>
      </Button>
    </section>
  );
}

function Field({
  id, label, error, children,
}: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <p className={styles.fieldError} id={`${id}-error`}>{error}</p>}
    </div>
  );
}

export function ExpenseForm({ today, showSubmitError }: { today: string; showSubmitError: boolean }) {
  const formId = useId();
  const [errors, setErrors] = useState<ExpenseErrors>({});
  const [submitError, setSubmitError] = useState(showSubmitError);
  const [receipt, setReceipt] = useState<ReceiptProps | null>(null);
  const [preview, setPreview] = useState<{ expense: ExpenseDraft; before: number; after: number } | null>(null);
  const submitted = useRef(false);
  const initialFields = showSubmitError ? expenseExampleFields : undefined;

  function control(name: ExpenseField) {
    const id = `${formId}-${name}`;
    return {
      id,
      name,
      "aria-invalid": errors[name] ? true : undefined,
      "aria-describedby": errors[name] ? `${id}-error` : undefined,
    };
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted.current) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const fields: ExpenseFields = {
      amount: String(formData.get("amount") ?? ""),
      title: String(formData.get("title") ?? ""),
      account: String(formData.get("account") ?? ""),
      category: String(formData.get("category") ?? ""),
      date: String(formData.get("date") ?? ""),
      comment: String(formData.get("comment") ?? ""),
    };
    const validated = validateExpense(fields, today);
    if (validated.errors) {
      setErrors(validated.errors);
      const firstInvalid = form.elements.namedItem(Object.keys(validated.errors)[0]);
      if (firstInvalid instanceof HTMLElement) firstInvalid.focus();
      return;
    }

    setErrors({});
    if (submitError) {
      persist(validated.expense);
      return;
    }

    const budget = getPocketBudget(readInitialBalance());
    const spent = getRecordedExpenseTotal();
    setPreview({
      expense: validated.expense,
      before: calculateOverviewAfterExpenses(budget, spent).available,
      after: calculateOverviewAfterExpenses(budget, spent + validated.expense.amountKopecks).available,
    });
  }

  function persist(draft: ExpenseDraft) {
    if (submitted.current) return;
    let expense: ExpenseOperation;
    try {
      expense = saveExpense(draft);
    } catch {
      setPreview(null);
      setSubmitError(true);
      return;
    }

    submitted.current = true;
    const budget = getPocketBudget(readInitialBalance());
    const { available } = calculateOverviewAfterExpenses(budget, getRecordedExpenseTotal());
    setReceipt({ expense, available });
  }

  if (receipt) return <ExpenseReceipt {...receipt} />;

  return (
    <>
      <form className={styles.form} hidden={preview !== null} method="post" noValidate onSubmit={handleSubmit}>
        <Field id={control("amount").id} label="Сумма" error={errors.amount}>
          <div className={styles.amount}>
            <input {...control("amount")} inputMode="decimal" autoComplete="off" placeholder="0" defaultValue={initialFields?.amount} required />
            <span aria-hidden="true">₽</span>
          </div>
        </Field>
        <Field id={control("title").id} label="Название покупки" error={errors.title}>
          <input {...control("title")} autoComplete="off" maxLength={80} defaultValue={initialFields?.title} required />
        </Field>
        <Field id={control("account").id} label="Оплачено со счёта" error={errors.account}>
          <select {...control("account")} defaultValue={initialFields?.account ?? ""} required>
            <option value="" disabled>Выбери счёт</option>
            {Object.entries(expenseAccounts).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field id={control("category").id} label="Категория" error={errors.category}>
          <select {...control("category")} defaultValue={initialFields?.category ?? ""} required>
            <option value="" disabled>Выбери категорию</option>
            {Object.entries(expenseCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field id={control("date").id} label="Дата" error={errors.date}>
          <input
            {...control("date")}
            autoComplete="off"
            placeholder="ДД.ММ.ГГГГ"
            maxLength={10}
            defaultValue={initialFields?.date ?? formatExpenseDate(today)}
            required
          />
        </Field>
        <Field id={control("comment").id} label="Комментарий" error={errors.comment}>
          <textarea {...control("comment")} rows={2} placeholder="Необязательно" maxLength={300} defaultValue={initialFields?.comment} />
        </Field>
        {submitError && (
          <div className={styles.submitError} role="alert">
            <p>Не удалось сохранить расход</p>
            <p>Введённые данные на месте. Попробуй ещё раз.</p>
          </div>
        )}
        <Button type="submit" size="lg">{submitError ? "Повторить" : "Показать изменения"}</Button>
      </form>
      {preview && (
        <section className={styles.receipt} aria-labelledby={`${formId}-preview`}>
          <div className={styles.confirmation} role="status">
            <h2 id={`${formId}-preview`}>Изменения после расхода</h2>
            <p>{preview.expense.title}</p>
          </div>
          <dl className={styles.receiptDetails}>
            <div className={`pocket-panel ${styles.receiptRow}`}>
              <dt>Сумма расхода</dt>
              <dd>{formatRubles(preview.expense.amountKopecks / 100)}</dd>
            </div>
            <div className={`pocket-panel ${styles.receiptRow}`}>
              <dt>Можно потратить сейчас</dt>
              <dd>{formatRubles(preview.before)}</dd>
            </div>
            <div className={`pocket-panel ${styles.receiptAmount}`}>
              <dt>После расхода останется</dt>
              <dd>{formatRubles(preview.after)}</dd>
            </div>
          </dl>
          <Button type="button" size="lg" onClick={() => persist(preview.expense)}>Записать расход</Button>
          <Button type="button" size="lg" variant="secondary" onClick={() => setPreview(null)}>Вернуться к форме</Button>
        </section>
      )}
    </>
  );
}
