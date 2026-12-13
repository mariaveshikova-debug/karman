import styles from "@/app/history/history.module.css";
import { PocketIcon, type PocketIconName } from "@/components/pocket-icon";
import { formatRubles } from "@/lib/my-pocket";
import { expenseAccounts, expenseCategories, type ExpenseOperation } from "@/lib/operations";
import Link from "next/link";
import { ConfirmDeletion } from "@/components/confirm-deletion";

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
  operations: readonly ExpenseOperation<string, string>[];
  accounts?: Record<string, string>;
  categories?: Record<string, string>;
  categoryCodes?: Record<string, string>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const grouped = new Map<string, ExpenseOperation<string, string>[]>();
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
            {dayOperations.map((operation) => (
              <li key={operation.id} className={`pocket-panel ${styles.entry}`}>
                <span className="pocket-icon-tile">
                  <PocketIcon name={getCategoryIcon(categoryCodes?.[operation.categoryId] ?? operation.categoryId)} />
                </span>
                <div className={styles.details}>
                  {onDelete ? (
                    <div className={styles.titleLine}>
                      <h3>{operation.title}</h3>
                      <Link className={`pocket-icon-action ${styles.edit}`} href={`/expenses/new?edit=${operation.id}`}
                        aria-label={`Изменить расход «${operation.title}»`}><PocketIcon name="pencil" /></Link>
                    </div>
                  ) : <h3>{operation.title}</h3>}
                  <p>{categories[operation.categoryId]} · {accounts[operation.accountId]}</p>
                </div>
                <div className={styles.trailing}>
                  <p className={styles.amount}>−{formatRubles(operation.amountKopecks / 100)}</p>
                  {onDelete && <ConfirmDeletion label={`Удалить расход «${operation.title}»`}
                    title="Удалить расход?" name={operation.title} description="После удаления доступный остаток будет пересчитан."
                    confirm="Удалить расход" confirmClassName={styles.confirmRemoval} action={onDelete.bind(null, operation.id)} />}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
