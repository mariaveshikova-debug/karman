import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const projectRef = process.argv[2]?.match(/^--project-ref=([a-z0-9]{20})$/)?.[1];
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && projectRef), "Use --project-ref=<approved test project>.");
const remote = projectRef ? [`--remote=${projectRef}`] : [];
const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));

function runCli(args) {
  const command = execFileSync(process.execPath, [cli, ...args], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  });
  return command;
}

function readHostedKeys() {
  try {
    const keys = JSON.parse(runCli(["projects", "api-keys", ...remote, "--reveal", "-o", "json"]));
    return {
      publishable: keys.find(({ type, api_key }) => type === "publishable" && api_key?.startsWith("sb_publishable_"))?.api_key,
      fixture: keys.find(({ type, api_key }) => type === "secret" && api_key?.startsWith("sb_secret_"))?.api_key,
    };
  } catch {
    throw new Error("Could not obtain test-project access through the authenticated Supabase CLI.");
  }
}

const endpoint = new URL(projectRef ? `https://${projectRef}.supabase.co` : process.env.SUPABASE_URL ?? "http://127.0.0.1:54321");
const hostedKeys = projectRef ? readHostedKeys() : null;
const key = hostedKeys?.publishable ?? process.env.SUPABASE_PUBLISHABLE_KEY;
const fixtureKey = hostedKeys?.fixture ?? process.env.SUPABASE_LOCAL_SECRET_KEY;
const password = projectRef ? `T3-aA!${randomUUID()}` : process.env.KARMAN_TEST_PASSWORD;
if (!projectRef) assert.equal(endpoint.origin, "http://127.0.0.1:54321", "Use the dedicated local Supabase endpoint.");
assert.ok(key && fixtureKey && password?.length >= 12, "Test credentials are unavailable.");

const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const operator = createClient(endpoint.origin, fixtureKey, clientOptions);
const run = randomUUID().slice(0, 8);
const users = [];
const privateValues = [key, fixtureKey, password];

function errorSummary(error) {
  return String(error?.message ?? error)
    .replaceAll(/(?:Bearer\s+|eyJ)[\w.-]+/g, "[redacted]")
    .split("\n").map((line) => privateValues.reduce((value, secret) => value.replaceAll(secret, "[redacted]"), line))
    .join("\n");
}

async function createFixture(label) {
  const email = `karman-${label}-${run}@example.com`;
  const { data: created, error } = await operator.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!error && created.user?.id, `Could not create fixture ${label}.`);
  assert.match(created.user.id, /^[a-f0-9-]{36}$/i);
  users.push(created.user.id);
  const response = await fetch(new URL("/auth/v1/token?grant_type=password", endpoint), {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }), redirect: "error",
  });
  const signedIn = await response.json();
  console.log(`Auth ${label}: POST password -> HTTP ${response.status}`);
  assert.ok(response.ok && signedIn.access_token && signedIn.refresh_token, `Auth did not accept fixture ${label}.`);
  privateValues.push(signedIn.access_token, signedIn.refresh_token);
  return { id: created.user.id, email, token: signedIn.access_token, refreshToken: signedIn.refresh_token };
}

const accountA = randomUUID();
const accountB = randomUUID();
const emptyAccountA = randomUUID();
const expenseA = randomUUID();
const expenseB = randomUUID();
const verifyCorrections = process.env.KARMAN_TEST_KT4 === "1";

function fixtureSql(statement) {
  runCli(["db", "query", ...remote, ...(projectRef ? ["--yes"] : []), statement]);
}

async function runChecks() {
  const a = await createFixture("a");
  const b = await createFixture("b");
  const admin = await createFixture("admin");
  try {
    // The operator provisions fixtures. The assertions use publishable-key or user sessions.
    fixtureSql(`
    begin;
    insert into private.user_roles values ('${admin.id}', 'admin');
    insert into public.accounts (id, user_id, name, opening_balance_kopecks) values
      ('${accountA}', '${a.id}', 'Счёт А', 100000), ('${accountB}', '${b.id}', 'Счёт Б', 200000),
      ('${emptyAccountA}', '${a.id}', 'Пустой счёт А', 0);
    commit;
    `);
  } catch {
    throw new Error("Could not provision SQL fixtures through the authorized CLI.");
  }

  async function request(label, actor, path, method = "GET", payload) {
    const headers = { apikey: key, Prefer: "return=representation" };
    if (actor) headers.Authorization = `Bearer ${actor.token}`;
    if (payload) headers["Content-Type"] = "application/json";
    const response = await fetch(new URL(`/rest/v1/${path}`, endpoint), {
      method, headers, body: payload ? JSON.stringify(payload) : undefined, redirect: "error",
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    const result = Array.isArray(data) ? `rows=${data.length}` : `code=${data?.code ?? "-"}`;
    console.log(`${label}: ${method} -> HTTP ${response.status} ${result}`);
    return { ok: response.ok, status: response.status, data };
  }

  function expectRows(result, count) {
    assert.ok(result.ok && Array.isArray(result.data) && result.data.length === count,
      `Expected ${count} visible rows, received HTTP ${result.status}.`);
    return result.data;
  }

  assert.ok(!(await request("Guest operations", null, "operations?select=id")).ok);
  assert.ok(!(await request("Guest cannot write", null, "operations", "POST", { amount_kopecks: 1 })).ok);
  const [category] = expectRows(await request("A reads categories", a, "categories?code=eq.groceries&select=id"), 1);
  const payload = (id, accountId) => ({
    id, account_id: accountId, category_id: category.id, amount_kopecks: 12550,
    title: "Синтетический расход", occurred_on: "2026-01-01",
  });
  const row = (id) => `operations?id=eq.${id}&select=id,amount_kopecks`;
  expectRows(await request("A creates own expense", a, "operations?select=id", "POST", payload(expenseA, accountA)), 1);
  expectRows(await request("B creates own expense", b, "operations?select=id", "POST", payload(expenseB, accountB)), 1);
  expectRows(await request("A reads own expense", a, row(expenseA)), 1);
  expectRows(await request("A reads B", a, row(expenseB)), 0);
  expectRows(await request("B reads A", b, row(expenseA)), 0);
  expectRows(await request("A patches B", a, row(expenseB), "PATCH", { amount_kopecks: 1 }), 0);
  expectRows(await request("A deletes B", a, row(expenseB), "DELETE"), 0);
  assert.equal(expectRows(await request("B verifies own expense", b, row(expenseB)), 1)[0].amount_kopecks, 12550);
  assert.ok(!(await request("A tries B account", a, "operations", "POST", payload(randomUUID(), accountB))).ok);
  assert.ok(!(await request("A tries to change owner", a, row(expenseA), "PATCH", { user_id: b.id })).ok);
  assert.ok(!(await request("A tries to change role", a, "user_roles", "POST", { user_id: a.id, role: "admin" })).ok);
  assert.equal((await request("A verifies own role", a, "rpc/is_app_admin", "POST", {})).data, false);
  assert.ok(!(await request("A tries invalid amount", a, row(expenseA), "PATCH", { amount_kopecks: 0 })).ok);
  assert.ok(!(await request("A tries blank title", a, row(expenseA), "PATCH", { title: " " })).ok);
  assert.ok(!(await request("A tries future date", a, row(expenseA), "PATCH", { occurred_on: "9999-12-31" })).ok);

  const readBudget = () => request("A reads budget", a, "rpc/expense_budget", "POST", {});
  assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 87450);
  expectRows(await request("A updates own expense", a, row(expenseA), "PATCH", { amount_kopecks: 20001 }), 1);
  assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 79999);
  expectRows(await request("A deletes own expense", a, row(expenseA), "DELETE"), 1);
  assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 100000);
  if (verifyCorrections) {
    const fullId = randomUUID();
    expectRows(await request("A spends 1000", a, "operations?select=id", "POST", {
      ...payload(fullId, accountA), amount_kopecks: 100000,
    }), 1);
    const excess = await request("A tries editing 1000 to 1500", a, row(fullId), "PATCH", { amount_kopecks: 150000 });
    assert.equal(excess.status, 400);
    assert.equal(excess.data?.code, "P0001");
    assert.equal(excess.data?.message, "insufficient_budget_balance");
    assert.equal(expectRows(await request("A verifies saved 1000", a, row(fullId)), 1)[0].amount_kopecks, 100000);
    assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 0);
    expectRows(await request("A removes full expense", a, row(fullId), "DELETE"), 1);

    const emptyAccount = await request("A tries an empty account with a positive total", a, "operations", "POST", {
      ...payload(randomUUID(), emptyAccountA), amount_kopecks: 1,
    });
    assert.equal(emptyAccount.status, 400);
    assert.equal(emptyAccount.data?.message, "insufficient_account_balance");
    const ids = [randomUUID(), randomUUID()];
    const parallel = await Promise.all(ids.map((id) => request("A sends concurrent 600", a, "operations?select=id", "POST", {
      ...payload(id, accountA), amount_kopecks: 60000,
    })));
    assert.deepEqual(parallel.map(({ status }) => status).sort(), [201, 400]);
    assert.equal(parallel.find(({ status }) => status === 400)?.data?.message, "insufficient_budget_balance");
    const [persisted] = expectRows(await request("A verifies one concurrent expense", a, "operations?select=id,amount_kopecks"), 1);
    assert.equal(persisted.amount_kopecks, 60000);
    assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 40000);
    expectRows(await request("A removes concurrent expense", a, row(persisted.id), "DELETE"), 1);

    const [usedCategory] = expectRows(await request("Admin seeds a category in use", admin, "categories", "POST", {
      code: `test-${run}-used`, name: "Категория с операцией",
    }), 1);
    expectRows(await request("B uses the synthetic category", b, row(expenseB), "PATCH", { category_id: usedCategory.id }), 1);
    const deleteCategory = (label, actor, id) => request(label, actor, "rpc/delete_unused_category", "POST", { category_id: id });
    assert.equal((await deleteCategory("Guest cannot call category deletion", null, usedCategory.id)).status, 401);
    assert.equal((await deleteCategory("A cannot delete a category", a, usedCategory.id)).status, 403);
    const protectedCategory = await deleteCategory("Admin cannot delete a category in use", admin, usedCategory.id);
    assert.equal(protectedCategory.status, 200);
    assert.equal(protectedCategory.data, "in_use");
    assert.equal(expectRows(await request("B verifies surviving expense", b, row(expenseB)), 1)[0].amount_kopecks, 12550);
    expectRows(await request("Admin archives category in use", admin, `categories?id=eq.${usedCategory.id}`, "PATCH", { is_active: false }), 1);
  }
  expectRows(await request("Admin cannot read B", admin, row(expenseB)), 0);
  expectRows(await request("Admin cannot read accounts", admin, "accounts?select=id"), 0);
  assert.equal((await request("Admin verifies own role", admin, "rpc/is_app_admin", "POST", {})).data, true);
  assert.ok(!(await request("Admin cannot write B operation", admin, "operations", "POST", payload(randomUUID(), accountB))).ok);
  assert.ok(!(await request("A cannot add a category", a, "categories", "POST", { code: `test-${run}-a`, name: "Blocked" })).ok);
  const [archivedCategory] = expectRows(
    await request("Admin adds a category", admin, "categories", "POST", { code: `test-${run}`, name: "Тест" }),
    1,
  );
  expectRows(await request("Admin disables a category", admin, `categories?code=eq.test-${run}`, "PATCH", { is_active: false }), 1);
  assert.ok(!(await request("A tries archived category", a, "operations", "POST", {
    ...payload(randomUUID(), accountA), category_id: archivedCategory.id,
  })).ok);
  const rejectedLogin = await fetch(new URL("/auth/v1/token?grant_type=password", endpoint), {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email: a.email, password: `invalid-${password}` }), redirect: "error",
  });
  console.log(`Auth wrong password: POST -> HTTP ${rejectedLogin.status}`);
  assert.equal(rejectedLogin.status, 400);

  if (process.env.KARMAN_TEST_APP_URL) {
    const app = new URL(process.env.KARMAN_TEST_APP_URL);
    assert.ok(app.protocol === "http:" && ["127.0.0.1", "localhost"].includes(app.hostname));
    const { chromium, expect } = await import("@playwright/test");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const signIn = async (fixture) => {
        await page.goto(new URL("/login", app).href);
        await page.getByLabel("Почта").fill(fixture.email);
        await page.getByLabel("Пароль").fill(password);
        await page.getByRole("button", { name: "Войти", exact: true }).click();
      };

      await page.goto(new URL("/history", app).href);
      await expect(page).toHaveURL(/\/login$/);
      await page.getByLabel("Почта").fill(a.email);
      await page.getByLabel("Пароль").fill(`invalid-${password}`);
      await page.getByRole("button", { name: "Войти", exact: true }).click();
      await expect(page.getByText("Не удалось войти. Проверьте почту и пароль", { exact: true })).toBeVisible();
      await signIn(a);
      await expect(page.getByRole("heading", { name: "Мой карман" })).toBeVisible();
      await page.getByRole("link", { name: "Записать", exact: true }).click();
      await page.getByLabel("Сумма").fill("125,50");
      await page.getByLabel("Название покупки").fill("Синтетический расход из браузера");
      await page.getByLabel("Оплачено со счёта").selectOption(accountA);
      await page.getByLabel("Категория").selectOption(category.id);
      await page.getByRole("button", { name: "Записать расход" }).click();
      await expect(page.getByRole("heading", { name: "Изменения после расхода" })).toBeVisible();
      assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 100000);
      await page.getByRole("button", { name: "Сохранить", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Расход сохранён" })).toBeVisible();
      assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 87450);
      await page.getByRole("link", { name: "Посмотреть историю" }).click();
      await expect(page).toHaveURL(/\/history$/);
      await page.reload();
      const historyRow = page.getByRole("listitem").filter({ hasText: "Синтетический расход из браузера" });
      await expect(historyRow).toContainText("−125,50 ₽");
      const filters = page.getByRole("navigation", { name: "Виды операций" });
      await expect(filters.getByRole("link")).toHaveText(["Все", "Расходы", "Доходы", "Переводы"]);
      await historyRow.getByRole("link", { name: /Изменить расход/ }).click();
      await page.getByLabel("Сумма").fill("1500");
      await page.getByRole("button", { name: "Записать расход" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Недостаточно средств в общем бюджете" })).toBeVisible();
      assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 87450);
      await page.getByLabel("Сумма").fill("200,01");
      await page.getByRole("button", { name: "Записать расход" }).click();
      await page.getByRole("button", { name: "Сохранить", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toBeVisible();
      assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 79999);
      await page.getByRole("link", { name: "Посмотреть историю" }).click();
      await expect(historyRow).toContainText("200,01");
      const remove = historyRow.getByRole("button", { name: /Удалить расход/ });
      const modal = page.getByRole("dialog", { name: "Удалить расход?" });
      await page.setViewportSize({ width: 375, height: 900 });
      const pencil = historyRow.getByRole("link", { name: /Изменить расход/ });
      for (const control of [remove, pencil]) {
        const bounds = await control.boundingBox();
        assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44);
      }
      for (const width of [375, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const [title, edit, trash] = await Promise.all([
          historyRow.getByRole("heading", { name: "Синтетический расход из браузера" }).boundingBox(),
          pencil.boundingBox(),
          remove.boundingBox(),
        ]);
        assert.ok(title && edit && trash);
        assert.ok(edit.x >= title.x + title.width - 1);
        assert.ok(Math.abs((edit.y + edit.height / 2) - (title.y + title.height / 2)) <= 1);
        assert.ok(trash.x > edit.x && trash.y < edit.y + edit.height);
      }
      await page.setViewportSize({ width: 375, height: 900 });
      await remove.click();
      await expect(modal.getByRole("button", { name: "Отмена" })).toBeFocused();
      const confirmRemoval = modal.getByRole("button", { name: "Удалить расход", exact: true });
      const baseRed = await confirmRemoval.evaluate((button) => getComputedStyle(button).backgroundColor);
      await page.keyboard.press("Shift+Tab");
      await expect(confirmRemoval).toBeFocused();
      await expect(confirmRemoval).toHaveCSS("outline-color", baseRed);
      await expect(confirmRemoval).toHaveCSS("outline-style", "solid");
      await confirmRemoval.hover();
      await expect(confirmRemoval).not.toHaveCSS("background-color", baseRed);
      const hoverRed = await confirmRemoval.evaluate((button) => getComputedStyle(button).backgroundColor);
      await page.mouse.down();
      await expect(confirmRemoval).not.toHaveCSS("background-color", hoverRed);
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await page.keyboard.press("Escape");
      await expect(modal).not.toBeVisible();
      await expect(remove).toBeFocused();
      await remove.click();
      await modal.getByRole("button", { name: "Отмена" }).click();
      await expect(historyRow).toContainText("200,01");
      await remove.click();
      await modal.getByRole("button", { name: "Удалить расход", exact: true }).click();
      await expect(historyRow).toHaveCount(0);
      assert.equal(expectRows(await readBudget(), 1)[0].total_kopecks, 100000);
      const exactEditId = randomUUID();
      expectRows(await request("A spends full balance", a, "operations?select=id", "POST", {
        ...payload(exactEditId, accountA), title: "Расход 1 000 ₽", amount_kopecks: 100000,
      }), 1);
      await page.goto(new URL(`/expenses/new?edit=${exactEditId}`, app).href);
      await expect(page.getByLabel("Сумма")).toHaveValue("1000");
      await page.getByLabel("Сумма").fill("1500");
      await page.getByRole("button", { name: "Записать расход" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Недостаточно средств в общем бюджете" })).toBeVisible();
      await expect(page.getByLabel("Сумма")).toHaveValue("1500");
      assert.equal(expectRows(await request("A verifies unchanged original expense", a, row(exactEditId)), 1)[0].amount_kopecks, 100000);
      expectRows(await request("A deletes exact-edit fixture", a, row(exactEditId), "DELETE"), 1);
      await page.getByRole("link", { name: "Мой карман" }).click();
      await page.getByRole("link", { name: "Мой профиль" }).click();
      await expect(page.getByRole("heading", { name: "Мой профиль" })).toBeVisible();
      await expect(page.getByText(a.email, { exact: true })).toBeVisible();
      await expect(page.getByText("Роль:", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Выйти из аккаунта" }).click();
      await expect(page).toHaveURL(/\/login$/);
      await page.goto(new URL("/history", app).href);
      await expect(page).toHaveURL(/\/login$/);
      await signIn(admin);
      await expect(page.getByRole("heading", { name: "Категории" })).toBeVisible();
      const deleteCategory = page.getByRole("button", { name: "Удалить категорию «Тест»" });
      const categorySection = page.locator("section").filter({ has: deleteCategory });
      const saveCategory = categorySection.getByRole("button", { name: "Сохранить", exact: true });
      await expect(deleteCategory).toHaveText("Удалить");
      await expect(categorySection.getByRole("checkbox", { name: "Активна" })).toBeVisible();
      const [saveBox, deleteBox] = await Promise.all([saveCategory.boundingBox(), deleteCategory.boundingBox()]);
      assert.ok(saveBox && deleteBox && saveBox.x === deleteBox.x && saveBox.width === deleteBox.width && saveBox.height === deleteBox.height);
      for (const property of ["font-size", "font-weight", "line-height"]) {
        const savedStyle = await saveCategory.evaluate((button, prop) => getComputedStyle(button).getPropertyValue(prop), property);
        await expect(deleteCategory).toHaveCSS(property, savedStyle);
      }
      const baseColor = await deleteCategory.evaluate((button) => getComputedStyle(button).color);
      await deleteCategory.hover();
      await expect(deleteCategory).toHaveCSS("color", baseRed);
      await expect(deleteCategory).not.toHaveCSS("color", baseColor);
      await deleteCategory.click();
      const categoryModal = page.getByRole("dialog", { name: "Удалить категорию?" });
      await expect(categoryModal).toBeVisible();
      await categoryModal.getByRole("button", { name: "Отмена" }).click();
      await expect(deleteCategory).toBeVisible();
      if (verifyCorrections) {
        await deleteCategory.click();
        await categoryModal.getByRole("button", { name: "Удалить категорию", exact: true }).click();
        await expect(page.getByText("Категория удалена.", { exact: true })).toBeVisible();
        await expect(deleteCategory).toHaveCount(0);
        const usedCategory = page.getByRole("button", { name: "Удалить категорию «Категория с операцией»" });
        await usedCategory.click();
        await categoryModal.getByRole("button", { name: "Удалить категорию", exact: true }).click();
        await expect(page.getByText(/Категория используется в операциях/)).toBeVisible();
        await expect(usedCategory).toBeVisible();
      }
      await page.getByRole("link", { name: "Мой профиль" }).click();
      await expect(page.getByText(admin.email, { exact: true })).toBeVisible();
      await expect(page.getByText("Роль:", { exact: true })).toBeVisible();
      await expect(page.getByText("Администратор", { exact: true })).toBeVisible();
      console.log("Browser: sign-in, CRUD, budget, sign-out and administrator routing passed.");
    } finally {
      await browser.close();
    }
  }
  const logout = await fetch(new URL("/auth/v1/logout?scope=local", endpoint), {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${a.token}` }, redirect: "error",
  });
  console.log(`Auth logout: POST -> HTTP ${logout.status}`);
  assert.equal(logout.status, 204);
  const refresh = await fetch(new URL("/auth/v1/token?grant_type=refresh_token", endpoint), {
    method: "POST", headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: a.refreshToken }), redirect: "error",
  });
  console.log(`Auth refresh after logout: POST -> HTTP ${refresh.status}`);
  assert.equal(refresh.status, 400);
}

try {
  await runChecks();
} catch (error) {
  console.error(errorSummary(error));
  process.exitCode = 1;
} finally {
  if (users.length > 0) {
    try {
      fixtureSql(`
        begin;
        delete from public.operations where account_id in ('${accountA}', '${accountB}', '${emptyAccountA}');
        delete from public.accounts where id in ('${accountA}', '${accountB}', '${emptyAccountA}');
        delete from public.categories where code in ('test-${run}', 'test-${run}-used');
        commit;
      `);
      for (const id of users) {
        const { error } = await operator.auth.admin.deleteUser(id);
        assert.ok(!error, "Could not delete a synthetic Auth user.");
      }
      console.log("Synthetic test data removed.");
    } catch {
      console.error("Could not finish cleaning up the synthetic test data.");
      process.exitCode = 1;
    }
  }
}
