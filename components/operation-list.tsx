import styles from "@/app/history/history.module.css";
import { PocketIcon, type PocketIconName } from "@/components/pocket-icon";
import { formatRubles } from "@/lib/my-pocket";
import { expenseAccounts, expenseCategories, type ExpenseOperation } from "@/lib/operations";
import Link from "next/link";
import { ConfirmDeletion } from "@/components/confirm-deletion";
import type { StoredHistoryOperation } from "@/lib/supabase/expense-repository";

const categoryIcons: Record<ExpenseOperation["categoryId"], PocketIconName> = {
  groceries: "cart",
  transport: "plane",
  home: "home",
  leisure: "gift",
  other: "wallet",
};

const groupDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function getCategoryIcon(code: string): PocketIconName {
  return Object.hasOwn(categoryIcons, code) ? categoryIcons[code as keyof typeof categoryIcons] : "wallet";
}

export function OperationList({
  operations, accounts = expenseAccounts, categories = expenseCategories, categoryCodes, onDelete,
}: {
  operations: readonly StoredHistoryOperation[];
  accounts?: Record<string, string>;
  categories?: Record<string, string>;
  categoryCodes?: Record<string, string>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const grouped = new Map<string, StoredHistoryOperation[]>();
  const latestFirst = [...operations].sort((a, b) => b.date.localeCompare(a.date));
  for (const operation of latestFirst) {
    const group = grouped.get(operation.date);
    if (group) group.push(operation);
    else grouped.set(operation.date, [operation]);
  }

  return (
    <div className={styles.history}>
      {Array.from(grouped, ([date, dayOperations]) => (
        <section key={date} className={styles.group} aria-labelledby={`operations-${date}`}>
          <h2 id={`operations-${date}`}>
            <time dateTime={date}>{groupDate.format(new Date(date))}</time>
          </h2>
          <ul className={styles.entries}>
            {dayOperations.map((operation) => {
              const expense = operation.type === "expense";
              const editable = onDelete && expense && !operation.planId;
              return (
              <li key={operation.id} className={`pocket-panel ${styles.entry}`}>
                <span className="pocket-icon-tile">
                  <PocketIcon name={expense ? getCategoryIcon(categoryCodes?.[operation.categoryId] ?? operation.categoryId) : "wallet"} />
                </span>
                <div className={styles.details}>
                  {editable ? (
                    <div className={styles.titleLine}>
                      <h3>{operation.title}</h3>
                      <Link className={`pocket-icon-action ${styles.edit}`} href={`/expenses/new?edit=${operation.id}`}
                        aria-label={`Изменить расход «${operation.title}»`}><PocketIcon name="pencil" /></Link>
                    </div>
                  ) : <h3>{operation.title}</h3>}
                  <p>{expense ? categories[operation.categoryId] : "Поступление"} · {accounts[operation.accountId]}</p>
                  {operation.planId && <Link className="underline" href={`/plans?plan=${operation.planId}`}>Связанный план</Link>}
                </div>
                <div className={styles.trailing}>
                  <p className={styles.amount}>{expense ? "−" : "+"}{formatRubles(operation.amountKopecks / 100)}</p>
                  {editable && <ConfirmDeletion label={`Удалить расход «${operation.title}»`}
                    title="Удалить расход?" name={operation.title} description="После удаления доступный остаток будет пересчитан."
                    confirm="Удалить расход" confirmClassName={styles.confirmRemoval} action={onDelete.bind(null, operation.id)} />}
                </div>
              </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
