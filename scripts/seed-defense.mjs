import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

export const defenseEmails = {
  primary: "demo@karman.example",
  isolation: "demo2@karman.example",
  admin: "admin@karman.example",
};

const accounts = [
  { name: "Основная карта", opening: 4_450_000 },
  { name: "Наличные", opening: 550_000 },
];
const pockets = [
  { title: "На поездку", account: "Основная карта", goal: 2_500_000, saved: 800_000 },
  { title: "На обучение", account: "Основная карта", goal: 1_500_000, saved: 300_000 },
];
const expenses = [
  { title: "Учебники", category: "other", account: "Основная карта", amount: 300_000, offset: -6 },
  { title: "Продукты", category: "groceries", account: "Основная карта", amount: 160_000, offset: -3 },
  { title: "Поездка на метро", category: "transport", account: "Основная карта", amount: 15_000, offset: -2 },
  { title: "Кофе", category: "leisure", account: "Наличные", amount: 25_000, offset: -1 },
];
const plans = [
  { title: "Домашний интернет", kind: "expense", account: "Основная карта", category: "home", amount: 100_000, offset: 3 },
  { title: "Аренда квартиры", kind: "expense", account: "Основная карта", category: "home", amount: 1_800_000, offset: 4, reserve: true },
  { title: "Зарплата", kind: "income", account: "Основная карта", amount: 2_200_000, offset: 5 },
  { title: "Пополнение на поездку", kind: "savings", account: "Основная карта", pocket: "На поездку", amount: 200_000, offset: 5 },
];

export function defenseToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
}

function day(base, offset) {
  const date = new Date(base + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function requestId(userId, purpose) {
  const hex = createHash("sha256").update(`karman-defense-v1:${userId}:${purpose}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function result(data, label) {
  if (data.error) throw new Error(`${label}: ошибка базы (${data.error.code || "unknown"}).`);
  return data.data;
}

function assertDefenseSnapshot(snapshot, primary) {
  const sum = (field) => snapshot.accounts.reduce((total, account) => total + account[field], 0);
  const balance = sum("balance_kopecks");
  const saved = sum("saved_kopecks");
  const reserved = sum("reserved_kopecks");
  if (primary ? (balance !== 4_500_000 || saved !== 1_100_000 || reserved !== 1_800_000
    || snapshot.accounts.length !== 2 || snapshot.plans.length !== 4 || snapshot.pockets.length !== 2)
    : (balance !== 250_000 || saved !== 0 || reserved !== 0
      || snapshot.accounts.length !== 1 || snapshot.plans.length !== 0 || snapshot.pockets.length !== 0)) {
    throw new Error("Снимок отличается от демонстрационного. Остановите подготовку и проверьте данные аккаунта.");
  }
  return { balance, saved, reserved, available: balance - saved - reserved };
}

export async function seedDefenseBudget(client, email, base) {
  const user = result(await client.auth.getUser(), "Пользователь")?.user;
  if (user?.email !== email || ![defenseEmails.primary, defenseEmails.isolation].includes(email)) {
    throw new Error("Заполнение разрешено только для двух демонстрационных владельцев.");
  }
  if (result(await client.rpc("is_app_admin"), "Роль")) throw new Error("Личные данные администратора пропущены.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(base) || day(base, 0) !== base || base > defenseToday()) {
    throw new Error("Укажите фактическую дату подготовки по Москве в формате ГГГГ-ММ-ДД.");
  }
  const primary = email === defenseEmails.primary;
  const accountSpecs = primary ? accounts : [{ name: "Личная карта", opening: 250_000 }];
  const before = result(await client.rpc("budget_snapshot"), "Исходный бюджет");
  if (before.accounts.some((account) => !accountSpecs.some(({ name }) => name === account.name))) {
    throw new Error("В аккаунте есть посторонние счета. Данные не перезаписываются.");
  }
  const operationIds = new Set((primary ? expenses : []).map(({ title }) => requestId(user.id, `expense:${title}`)));
  const currentOperations = result(await client.from("operations").select("id"), "Исходная история");
  if (currentOperations.some(({ id }) => !operationIds.has(id))) {
    throw new Error("В аккаунте есть посторонние операции. Данные не перезаписываются.");
  }

  const ids = new Map();
  for (const { name, opening } of accountSpecs) {
    const id = result(await client.rpc("create_budget_account", {
      request_id: requestId(user.id, `account:${name}`), account_name: name, opening_kopecks: opening,
    }), name);
    ids.set(name, id);
  }

  if (primary) {
    const catalog = result(await client.from("categories").select("code,id,is_active"), "Категории");
    const categoryId = (code) => {
      const category = catalog.find((item) => item.code === code && item.is_active);
      if (!category) throw new Error(`У демонстрационного сценария нет активной категории ${code}.`);
      return category.id;
    };
    for (const expense of expenses) {
      const columns = {
        id: requestId(user.id, `expense:${expense.title}`), title: expense.title,
        account_id: ids.get(expense.account), category_id: categoryId(expense.category),
        amount_kopecks: expense.amount, occurred_on: day(base, expense.offset), comment: "",
      };
      const inserted = await client.from("operations").insert(columns);
      if (inserted.error?.code === "23505") {
        const existing = result(await client.from("operations").select("*").eq("id", columns.id).maybeSingle(), expense.title);
        if (!existing || Object.entries(columns).some(([key, value]) => existing[key] !== value)) {
          throw new Error(`История отличается от подготовленного сценария: ${expense.title}.`);
        }
      } else result(inserted, expense.title);
    }

    const pocketIds = new Map();
    for (const pocket of pockets) {
      const id = result(await client.rpc("save_savings_pocket", {
        request_id: requestId(user.id, `pocket:${pocket.title}`), account_id: ids.get(pocket.account),
        pocket_title: pocket.title, goal_kopecks: pocket.goal,
      }), pocket.title);
      pocketIds.set(pocket.title, id);
      result(await client.rpc("adjust_savings_pocket", {
        request_id: requestId(user.id, `reserve:${pocket.title}`), pocket_id: id, delta_kopecks: pocket.saved,
      }), pocket.title);
    }
    for (const plan of plans) {
      result(await client.rpc("save_budget_plan", {
        request_id: requestId(user.id, `plan:${plan.title}`),
        plan_kind: plan.kind, plan_title: plan.title, plan_amount: plan.amount, plan_date: day(base, plan.offset),
        plan_account: ids.get(plan.account), plan_pocket: pocketIds.get(plan.pocket) ?? null,
        plan_category: plan.category ? categoryId(plan.category) : null, plan_reserve: Boolean(plan.reserve),
      }), plan.title);
    }
  }

  const checked = result(await client.rpc("budget_snapshot"), "Итоговый бюджет");
  const writtenOperations = result(await client.from("operations").select("id"), "Итоговая история");
  if (writtenOperations.length !== operationIds.size || writtenOperations.some(({ id }) => !operationIds.has(id))) {
    throw new Error("История демонстрационного аккаунта отличается от ожидаемой.");
  }
  return assertDefenseSnapshot(checked, primary);
}

async function main() {
  const [flag, expectedOrigin] = process.argv.slice(2);
  const configuredUrl = process.env.KARMAN_DEFENSE_SUPABASE_URL;
  const key = process.env.KARMAN_DEFENSE_PUBLISHABLE_KEY;
  const date = process.env.KARMAN_DEFENSE_BASE_DATE;
  if (flag !== "--apply" || !expectedOrigin || !configuredUrl || !key?.startsWith("sb_publishable_") || !date) {
    throw new Error("Для записи явно укажите --apply <origin>, publishable key и дату демонстрации.");
  }
  const url = new URL(configuredUrl);
  if (url.origin !== expectedOrigin || url.protocol !== "https:" || url.pathname !== "/" || url.username || url.password || url.search || url.hash) {
    throw new Error("Целевой HTTPS-проект отличается от подтверждённого origin.");
  }
  const users = [
    { email: defenseEmails.primary, password: process.env.KARMAN_DEFENSE_DEMO_PASSWORD },
    { email: defenseEmails.isolation, password: process.env.KARMAN_DEFENSE_DEMO2_PASSWORD },
  ];
  if (users.some(({ password }) => !password)) throw new Error("Задайте локально оба пароля демонстрационных пользователей.");
  for (const { email, password } of users) {
    const client = createClient(url.origin, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    result(await client.auth.signInWithPassword({ email, password }), "Вход демонстрационного пользователя");
    const budget = await seedDefenseBudget(client, email, date);
    console.log(`${email}: свободно ${budget.available} коп.`);
    await client.auth.signOut({ scope: "local" });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Не удалось заполнить демонстрационный бюджет.");
    process.exitCode = 1;
  });
}
