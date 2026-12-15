import { expect, test } from "@playwright/test";

test("расход записывается один раз и уменьшает общий и доступный остатки", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Записать" }).click();
  await expect(page).toHaveURL(/\/expenses\/new$/);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Записать" })).toHaveAttribute("aria-current", "page");

  const amount = page.getByLabel("Сумма");
  await expect(page.getByLabel("Дата")).toHaveValue(/^\d{2}\.\d{2}\.\d{4}$/);
  await page.getByRole("button", { name: "Записать расход" }).click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await amount.fill("125,50");
  await page.getByLabel("Название покупки").fill("Кофе");
  await page.getByLabel("Оплачено со счёта").selectOption("card");
  await page.getByLabel("Категория").selectOption("groceries");
  await page.getByLabel("Комментарий").fill("По дороге домой");
  await page.getByRole("button", { name: "Записать расход" }).click();
  const preview = page.getByRole("region", { name: "Изменения после расхода" });
  await expect(preview).toContainText("19 874,50 ₽");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("karman:expense:")))).toEqual([]);
  await page.getByRole("button", { name: "Вернуться к форме" }).click();
  await expect(page.getByLabel("Комментарий")).toHaveValue("По дороге домой");
  await page.getByRole("button", { name: "Записать расход" }).click();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();

  const receipt = page.getByRole("region", { name: "Расход сохранён" });
  await expect(receipt).toContainText("Кофе");
  await expect(receipt).toContainText("125,50 ₽");
  await expect(receipt).toContainText("19 874,50 ₽");
  await page.getByRole("link", { name: "На главную" }).click();
  const available = page.getByRole("region", { name: "Можно потратить" });
  await expect(available).toContainText("19 874,50 ₽");
  await expect(page.getByRole("region", { name: "Всего денег" })).toContainText("99 874,50 ₽");
  await page.reload();
  await expect(available).toContainText("19 874,50 ₽");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("karman:expense:")).length)).toBe(1);
});

test("отказ сохранения оставляет поля заполненными и допускает повтор", async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    let failExpense = true;
    Storage.prototype.setItem = function (key, value) {
      if (failExpense && key.startsWith("karman:expense:")) {
        failExpense = false;
        throw new DOMException("Test failure", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    };
  });
  await page.goto("/expenses/new?submit=error");
  await expect(page.getByText("Не удалось сохранить расход")).toBeVisible();
  const title = page.getByLabel("Название покупки");
  await title.fill("Продукты на ужин");
  await page.getByRole("button", { name: "Записать расход" }).click();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(title).toHaveValue("Продукты на ужин");
  await expect(page.getByLabel("Сумма")).toHaveValue("600");
  await expect(page.getByLabel("Дата")).toHaveValue("30.10.2026");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("karman:expense:")))).toEqual([]);
  await page.getByRole("button", { name: "Записать расход" }).click();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("region", { name: "Расход сохранён" })).toContainText("Продукты на ужин");
});

test("предпросмотр без подтверждения не меняет бюджет и историю после перезагрузки", async ({ page }) => {
  await page.goto("/");
  const available = page.getByRole("region", { name: "Можно потратить" });
  await expect(available).toContainText("20 000 ₽");

  await page.getByRole("link", { name: "Записать" }).click();
  await page.getByLabel("Сумма").fill("125,50");
  await page.getByLabel("Название покупки").fill("Поездка на метро");
  await page.getByLabel("Оплачено со счёта").selectOption("card");
  await page.getByLabel("Категория").selectOption("transport");
  await page.getByRole("button", { name: "Записать расход" }).click();
  await expect(page.getByRole("region", { name: "Изменения после расхода" })).toContainText("19 874,50 ₽");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Записать расход" })).toBeVisible();
  await page.getByRole("link", { name: "История" }).click();
  await expect(page.getByRole("heading", { name: "Пока нет операций" })).toBeVisible();
  await page.getByRole("link", { name: "Мой карман" }).click();
  await expect(available).toContainText("20 000 ₽");
});

test("недостаток общего остатка оставляет исходные данные и не открывает предпросмотр", async ({ page }) => {
  await page.goto("/expenses/new?submit=error");
  await page.getByLabel("Сумма").fill("100000,01");
  await page.getByRole("button", { name: "Записать расход" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Недостаточно средств в общем бюджете" })).toBeVisible();
  await expect(page.getByLabel("Сумма")).toHaveValue("100000,01");
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test("прямое открытие адресов результата не записывает расход", async ({ page }) => {
  await page.goto("/expenses/new?submit=error");
  await expect(page.getByText("Не удалось сохранить расход")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  await page.goto("/expenses/new?submit=success");
  await expect(page.getByRole("heading", { name: "Расход сохранён" })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});
