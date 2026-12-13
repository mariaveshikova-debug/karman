import styles from "@/app/history/history.module.css";
import { PocketIcon, type PocketIconName } from "@/components/pocket-icon";
import { formatRubles } from "@/lib/my-pocket";
import { expenseAccounts, expenseCategories, type ExpenseOperation } from "@/lib/operations";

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

export function OperationList({ operations }: { operations: readonly ExpenseOperation[] }) {
  const grouped = new Map<string, ExpenseOperation[]>();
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
                <span className="pocket-icon-tile"><PocketIcon name={categoryIcons[operation.categoryId]} /></span>
                <div className={styles.details}>
                  <h3>{operation.title}</h3>
                  <p>{expenseCategories[operation.categoryId]} · {expenseAccounts[operation.accountId]}</p>
                </div>
                <p className={styles.amount}>−{formatRubles(operation.amountKopecks / 100)}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
