import { expect, test } from "@playwright/test";

test("записанный расход появляется в истории, в том числе после перезагрузки", async ({ page }) => {
  await page.goto("/expenses/new");
  await page.getByLabel("Сумма").fill("125,50");
  await page.getByLabel("Название покупки").fill("Поездка в метро");
  await page.getByLabel("Оплачено со счёта").selectOption("cash");
  await page.getByLabel("Категория").selectOption("transport");
  await page.getByLabel("Дата").fill("31.02.2026");
  await page.getByRole("button", { name: "Записать расход" }).click();
  await expect(page.getByLabel("Дата")).toBeFocused();
  await expect(page.getByText("Укажите дату в формате ДД.ММ.ГГГГ.")).toBeVisible();
  await page.getByLabel("Дата").fill("30.10.2026");
  await page.getByRole("button", { name: "Записать расход" }).click();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByRole("link", { name: "Посмотреть историю" }).click();

  await expect(page).toHaveURL(/\/history$/);
  const row = page.getByRole("listitem").filter({ hasText: "Поездка в метро" });
  await expect(row).toContainText("Транспорт · Наличные");
  await expect(row).toContainText("−125,50 ₽");
  await expect(page.getByRole("heading", { name: /30 октября 2026/ })).toBeVisible();
  await page.reload();
  await expect(row).toBeVisible();
  const filters = page.getByRole("navigation", { name: "Виды операций" });
  await filters.getByRole("link", { name: "Расходы" }).click();
  await expect(row).toBeVisible();
  await filters.getByRole("link", { name: "Доходы" }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Пока нет доходов" })).toBeVisible();
  await filters.getByRole("link", { name: "Переводы" }).click();
  await expect(page.getByRole("heading", { name: "Пока нет переводов" })).toBeVisible();
  await page.getByRole("link", { name: "Показать все операции" }).click();
  await expect(row).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "История" })).toHaveAttribute("aria-current", "page");
});

test("состояния истории доступны по URL и не записывают операции", async ({ page }) => {
  await page.goto("/history?state=loading");
  await expect(page.getByRole("status")).toContainText("Загружаем операции…");
  const tabs = page.getByRole("navigation", { name: "Виды операций" }).getByRole("link");
  await expect(tabs).toHaveText(["Все", "Расходы", "Доходы", "Переводы"]);

  await page.goto("/history?state=empty");
  await expect(page.getByRole("heading", { name: "Пока нет операций" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Записать расход" })).toHaveAttribute("href", "/expenses/new");

  await page.goto("/history?state=error");
  await expect(page.getByRole("heading", { name: "Не удалось загрузить операции" })).toBeVisible();
  await expect(tabs).toHaveCount(4);
  await page.getByRole("link", { name: "Повторить" }).click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(page.getByRole("heading", { name: "Пока нет операций" })).toBeVisible();

  await page.goto("/history?state=success");
  await expect(page.locator("main time")).toHaveText([/30 октября/, /28 октября/, /27 октября/]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test("реальный сбой чтения можно повторить без смены URL", async ({ page }) => {
  await page.addInitScript(() => {
    const storage = window.localStorage;
    const unavailableStorage = new Proxy(storage, {
      ownKeys() {
        throw new DOMException("Test failure", "SecurityError");
      },
      get(target, property) {
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get: () => unavailableStorage,
    });
    window.addEventListener("test:restore-local-storage", () => {
      Object.defineProperty(window, "localStorage", { configurable: true, get: () => storage });
    }, { once: true });
  });
  await page.goto("/history");
  await expect(page.getByRole("heading", { name: "Не удалось загрузить операции" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("test:restore-local-storage")));
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByRole("heading", { name: "Пока нет операций" })).toBeVisible();
  await expect(page).toHaveURL(/\/history$/);
});
