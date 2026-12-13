export const expenseAccounts = {
  card: "Т-Банк · Основная карта",
  cash: "Наличные",
} as const;

export const expenseCategories = {
  groceries: "Продукты",
  transport: "Транспорт",
  home: "Дом",
  leisure: "Досуг",
  other: "Другое",
} as const;

export type ExpenseField = "amount" | "title" | "account" | "category" | "date" | "comment";
export type ExpenseFields = Record<ExpenseField, string>;
export type ExpenseErrors = Partial<Record<ExpenseField, string>>;

export interface ExpenseDraft<
  AccountId extends string = keyof typeof expenseAccounts,
  CategoryId extends string = keyof typeof expenseCategories,
> {
  type: "expense";
  currency: "RUB";
  amountKopecks: number;
  title: string;
  accountId: AccountId;
  categoryId: CategoryId;
  date: string;
  comment: string;
}

export interface ExpenseOperation<
  AccountId extends string = keyof typeof expenseAccounts,
  CategoryId extends string = keyof typeof expenseCategories,
> extends ExpenseDraft<AccountId, CategoryId> {
  id: string;
}

function parseExpenseAmount(amount: string) {
  const value = amount.trim();
  if (!/^(?:\d{1,9}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[,.]\d{1,2})?$/.test(value)) return 0;
  const [rubles, kopecks = ""] = value.replace(/[ \u00a0\u202f]/g, "").split(/[,.]/);
  return Number(rubles) * 100 + Number(kopecks.padEnd(2, "0"));
}

function isCalendarDate(value: unknown): value is string {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !value.startsWith("0000")
    && new Date(value).toJSON()?.slice(0, 10) === value;
}

export function formatExpenseDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}

function parseExpenseDate(value: string): string | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const date = `${year}-${month}-${day}`;
  return isCalendarDate(date) ? date : null;
}

function hasOption<T extends object>(options: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.hasOwn(options, value);
}

export function validateExpense(
  fields: ExpenseFields,
  today: string,
) {
  return validateExpenseWithOptions(fields, today, {
    hasAccount: (id) => hasOption(expenseAccounts, id),
    hasCategory: (id) => hasOption(expenseCategories, id),
  });
}

export function validateExpenseWithOptions<AccountId extends string, CategoryId extends string>(
  fields: ExpenseFields,
  today: string,
  options: {
    hasAccount: (id: string) => id is AccountId;
    hasCategory: (id: string) => id is CategoryId;
  },
): { expense: ExpenseDraft<AccountId, CategoryId>; errors?: never } | { errors: ExpenseErrors; expense?: never } {
  const amountKopecks = parseExpenseAmount(fields.amount);
  const title = fields.title.trim();
  const comment = fields.comment.trim();
  const { account: accountId, category: categoryId } = fields;
  const date = parseExpenseDate(fields.date);
  const validAccount = options.hasAccount(accountId);
  const validCategory = options.hasCategory(categoryId);
  const errors: ExpenseErrors = {};

  if (!amountKopecks) errors.amount = "Введите корректную сумму больше нуля.";
  if (!title || title.length > 80) errors.title = title ? "Сократите название." : "Укажите название покупки.";
  if (!validAccount) errors.account = "Выберите счёт.";
  if (!validCategory) errors.category = "Выберите категорию.";
  if (!date) errors.date = "Укажите дату в формате ДД.ММ.ГГГГ.";
  else if (date > today) errors.date = "Дата расхода не может быть позже сегодняшней.";
  if (comment.length > 300) errors.comment = "Сократите комментарий.";

  if (Object.keys(errors).length || !validAccount || !validCategory || !date) return { errors };
  return {
    expense: { type: "expense", currency: "RUB", amountKopecks, title, accountId, categoryId, date, comment },
  };
}

const expenseKeyPrefix = "karman:expense:";
const expensesChanged = "karman:expenses-changed";

function isExpenseOperation(value: unknown): value is ExpenseOperation {
  if (!value || typeof value !== "object") return false;
  const operation = value as Partial<ExpenseOperation>;
  return typeof operation.id === "string"
    && operation.type === "expense"
    && operation.currency === "RUB"
    && typeof operation.amountKopecks === "number"
    && Number.isSafeInteger(operation.amountKopecks)
    && operation.amountKopecks > 0
    && operation.amountKopecks <= 99_999_999_999
    && typeof operation.title === "string"
    && typeof operation.comment === "string"
    && hasOption(expenseAccounts, operation.accountId)
    && hasOption(expenseCategories, operation.categoryId)
    && isCalendarDate(operation.date);
}

export function readExpenseOperations(): ExpenseOperation[] {
  const storage = window.localStorage;
  const operations: ExpenseOperation[] = [];
  for (const key of Object.keys(storage)) {
    if (!key.startsWith(expenseKeyPrefix)) continue;
    try {
      const value: unknown = JSON.parse(storage.getItem(key) ?? "null");
      if (isExpenseOperation(value) && key === expenseKeyPrefix + value.id) operations.push(value);
    } catch {
      // A malformed local record does not hide the remaining operations.
    }
  }
  return operations;
}

export function getRecordedExpenseTotal(): number {
  try {
    return readExpenseOperations().reduce((total, expense) => total + expense.amountKopecks, 0);
  } catch {
    return 0;
  }
}

export function saveExpense(expense: ExpenseDraft): ExpenseOperation {
  const operation = { ...expense, id: window.crypto.randomUUID() };
  window.localStorage.setItem(expenseKeyPrefix + operation.id, JSON.stringify(operation));
  window.dispatchEvent(new Event(expensesChanged));
  return operation;
}

export function subscribeToExpenses(callback: () => void): () => void {
  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key.startsWith(expenseKeyPrefix)) callback();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(expensesChanged, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(expensesChanged, callback);
  };
}
