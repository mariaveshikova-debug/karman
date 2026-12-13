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
import { checkExpenseBalance, expenseBalanceMessages, type ExpenseBalanceError } from "@/lib/expense-balance";
import {
  expenseAccounts,
  expenseCategories,
  formatExpenseDate,
  getRecordedExpenseTotal,
  saveExpense,
  validateExpense,
  validateExpenseWithOptions,
  type ExpenseDraft,
  type ExpenseErrors,
  type ExpenseField,
  type ExpenseFields,
  type ExpenseOperation,
} from "@/lib/operations";

interface ReceiptProps {
  expense: ExpenseOperation<string, string>;
  available: number;
  historyHref?: string;
  accountName?: string;
  editing?: boolean;
}

export function ExpenseReceipt({ expense, available, historyHref = "/history", accountName, editing }: ReceiptProps) {
  const heading = useId();
  return (
    <section className={styles.receipt} aria-labelledby={heading}>
      <div className={styles.confirmation} role="status">
        <h2 id={heading}>
          <span className="pocket-status-success"><PocketIcon name="check" /></span>
          {editing ? "Изменения сохранены" : "Расход сохранён"}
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
          <dd>{accountName ?? expenseAccounts[expense.accountId as keyof typeof expenseAccounts]}</dd>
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

interface LiveExpenseForm {
  accounts: Record<string, string>;
  categories: Record<string, string>;
  balances: Record<string, number>;
  totalKopecks: number;
  previous?: { fields: ExpenseFields; expense: ExpenseOperation<string, string> };
  persist: (id: string, fields: ExpenseFields) => Promise<ReceiptProps | { balanceError: ExpenseBalanceError } | null>;
}

export function ExpenseForm({
  today, showSubmitError, live,
}: { today: string; showSubmitError: boolean; live?: LiveExpenseForm }) {
  const formId = useId();
  const [errors, setErrors] = useState<ExpenseErrors>({});
  const [submitError, setSubmitError] = useState(showSubmitError);
  const [balanceError, setBalanceError] = useState<ExpenseBalanceError | null>(null);
  const [receipt, setReceipt] = useState<ReceiptProps | null>(null);
  const [preview, setPreview] = useState<{
    expense: ExpenseDraft<string, string>; fields: ExpenseFields; before: number; after: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const submitted = useRef(false);
  const running = useRef(false);
  const requestId = useRef<string | null>(null);
  const initialFields = live?.previous?.fields ?? (showSubmitError ? expenseExampleFields : undefined);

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
    setBalanceError(null);
    const formData = new FormData(form);
    const fields: ExpenseFields = {
      amount: String(formData.get("amount") ?? ""),
      title: String(formData.get("title") ?? ""),
      account: String(formData.get("account") ?? ""),
      category: String(formData.get("category") ?? ""),
      date: String(formData.get("date") ?? ""),
      comment: String(formData.get("comment") ?? ""),
    };
    const validated = live ? validateExpenseWithOptions(fields, today, {
      hasAccount: (id): id is string => Object.hasOwn(live.accounts, id),
      hasCategory: (id): id is string => Object.hasOwn(live.categories, id),
    }) : validateExpense(fields, today);
    if (validated.errors) {
      setErrors(validated.errors);
      const firstInvalid = form.elements.namedItem(Object.keys(validated.errors)[0]);
      if (firstInvalid instanceof HTMLElement) firstInvalid.focus();
      return;
    }

    setErrors({});
    if (live) {
      const error = checkExpenseBalance(live.totalKopecks, live.balances[fields.account], validated.expense, live.previous?.expense);
      if (error) {
        setBalanceError(error);
        const amount = form.elements.namedItem("amount");
        if (amount instanceof HTMLElement) amount.focus();
        return;
      }
      const after = live.totalKopecks + (live.previous?.expense.amountKopecks ?? 0) - validated.expense.amountKopecks;
      setPreview({ expense: validated.expense, fields, before: live.totalKopecks / 100, after: after / 100 });
      return;
    }

    const budget = getPocketBudget(readInitialBalance());
    const spent = getRecordedExpenseTotal();
    if (Math.round(budget.total * 100) - spent < validated.expense.amountKopecks) {
      setBalanceError("insufficient_budget_balance");
      return;
    }
    setPreview({
      expense: validated.expense,
      fields,
      before: calculateOverviewAfterExpenses(budget, spent).available,
      after: calculateOverviewAfterExpenses(budget, spent + validated.expense.amountKopecks).available,
    });
  }

  function persistDemo(fields: ExpenseFields) {
    if (submitted.current) return;
    const { expense: draft } = validateExpense(fields, today);
    if (!draft) return;
    const budget = getPocketBudget(readInitialBalance());
    if (Math.round(budget.total * 100) - getRecordedExpenseTotal() < draft.amountKopecks) {
      setPreview(null);
      setBalanceError("insufficient_budget_balance");
      return;
    }
    let expense: ExpenseOperation;
    try {
      expense = saveExpense(draft);
    } catch {
      setPreview(null);
      setSubmitError(true);
      return;
    }

    submitted.current = true;
    const { available } = calculateOverviewAfterExpenses(budget, getRecordedExpenseTotal());
    setReceipt({ expense, available });
  }

  async function persistLive(fields: ExpenseFields) {
    if (!live || running.current || submitted.current) return;
    running.current = true;
    setSaving(true);
    try {
      requestId.current ??= window.crypto.randomUUID();
      const result = await live.persist(requestId.current, fields);
      if (!result) throw new Error();
      if ("balanceError" in result) {
        setPreview(null);
        setSubmitError(false);
        setBalanceError(result.balanceError);
        return;
      }
      submitted.current = true;
      setReceipt({ ...result, accountName: live.accounts[result.expense.accountId], editing: Boolean(live.previous) });
    } catch {
      setPreview(null);
      setSubmitError(true);
    } finally {
      running.current = false;
      setSaving(false);
    }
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
            <option value="" disabled>Выберите счёт</option>
            {Object.entries(live?.accounts ?? expenseAccounts).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </Field>
        <Field id={control("category").id} label="Категория" error={errors.category}>
          <select {...control("category")} defaultValue={initialFields?.category ?? ""} required>
            <option value="" disabled>Выберите категорию</option>
            {Object.entries(live?.categories ?? expenseCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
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
        {balanceError && <p className={styles.submitError} role="alert">{expenseBalanceMessages[balanceError]}</p>}
        {submitError && !balanceError && (
          <div className={styles.submitError} role="alert">
            <p>Не удалось сохранить расход</p>
            <p>Данные сохранены в форме. Попробуйте ещё раз.</p>
          </div>
        )}
        <Button type="submit" size="lg">Записать расход</Button>
      </form>
      {preview && (
        <section className={styles.receipt} aria-labelledby={`${formId}-preview`}>
          <div className={styles.confirmation} role="status">
            <h2 id={`${formId}-preview`}>{live?.previous ? "Изменения бюджета" : "Изменения после расхода"}</h2>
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
          <Button type="button" size="lg" disabled={saving} onClick={() => live ? persistLive(preview.fields) : persistDemo(preview.fields)}>
            Сохранить
          </Button>
          <Button type="button" size="lg" variant="secondary" disabled={saving} onClick={() => setPreview(null)}>Вернуться к форме</Button>
        </section>
      )}
    </>
  );
}
