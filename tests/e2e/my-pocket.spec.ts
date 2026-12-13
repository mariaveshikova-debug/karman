import { expect, test } from "@playwright/test";

test("главная показывает финансовый обзор, карманы и планы", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мой карман");
  const available = page.getByRole("region", { name: "Можно потратить" });
  await expect(available).toContainText("20 000 ₽");
  const balance = page.getByRole("region", { name: "Всего денег" });
  await expect(balance).toContainText("100 000 ₽");
  await expect(balance.getByText("В накопительных карманах").locator("..")).toContainText("25 000 ₽");
  await expect(balance.getByText("Запланированные расходы").locator("..")).toContainText("55 000 ₽");

  const pockets = page.getByRole("region", { name: "Мои карманы" });
  const cards = pockets.getByRole("article");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText("15 000 ₽ из 60 000 ₽");
  await expect(cards.nth(0).getByRole("progressbar")).toHaveAttribute("value", "15000");
  await expect(cards.nth(1)).toContainText("7 000 ₽");
  await expect(cards.nth(1)).toContainText("Без конкретной цели");
  await expect(cards.nth(1).getByRole("progressbar")).toHaveCount(0);

  const plans = page.getByRole("region", { name: "Ближайшие планы" }).getByRole("listitem");
  await expect(plans).toHaveCount(2);
  await expect(plans.nth(0)).toContainText("Новый год");
  await expect(plans.nth(0)).toContainText("Бюджет 40 000 ₽");
  await expect(plans.nth(1)).toContainText("День рождения друга");
  await expect(plans.nth(1)).toContainText("Бюджет 5 000 ₽");
  await expect(page.getByRole("heading", { name: "По карману ли покупка?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Совет Кармана" })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Нижняя навигация" });
  await expect(nav.locator("a, button")).toHaveText([
    "Мой карман", "Планы", "Записать", "История", "Счета",
  ]);
  await expect(nav.getByRole("link", { name: "Мой карман" })).toHaveAttribute("aria-current", "page");
  for (const button of await nav.getByRole("button").all()) {
    await expect(button).toBeDisabled();
  }
  await expect(page.getByText("Загружаем твой бюджет…")).toHaveCount(0);
  await expect(page.getByText("Проверить серверный маршрут")).toHaveCount(0);
});

test("URL состояний не меняют данные, а повтор открывает бюджет", async ({ page }) => {
  const available = page.getByRole("region", { name: "Можно потратить" });
  const storageSnapshot = () => page.evaluate(() => [
    Object.entries(localStorage).sort(),
    Object.entries(sessionStorage).sort(),
  ]);
  await page.goto("/");
  await expect(available).toContainText("20 000 ₽");
  const initialStorage = await storageSnapshot();

  await page.goto("/?state=loading");
  await expect(page.getByRole("status")).toContainText("Загружаем твой бюджет…");
  await expect(available).toHaveCount(0);
  expect(await storageSnapshot()).toEqual(initialStorage);

  await page.goto("/?state=empty");
  await expect(page.getByRole("heading", { name: "Настрой свой бюджет" })).toBeVisible();
  await expect(page.getByText("Добавь счета, накопления и планы, чтобы узнать, сколько денег можно потратить")).toBeVisible();
  await expect(page.getByRole("button", { name: "Настроить бюджет" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Сохранить баланс" })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(available).toHaveCount(0);
  expect(await storageSnapshot()).toEqual(initialStorage);

  await page.goto("/?state=error");
  await expect(page.getByRole("heading", { name: "Не удалось загрузить данные" })).toBeVisible();
  await expect(available).toHaveCount(0);
  expect(await storageSnapshot()).toEqual(initialStorage);
  await page.getByRole("link", { name: "Повторить" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(available).toContainText("20 000 ₽");
  expect(await storageSnapshot()).toEqual(initialStorage);

  await page.goto("/?state=unknown");
  await expect(available).toContainText("20 000 ₽");
  await page.goto("/?state=error&state=empty");
  await expect(available).toContainText("20 000 ₽");
});

test("ранее сохранённый баланс доступен на главной и после повтора", async ({ page }) => {
  const available = page.getByRole("region", { name: "Можно потратить" });
  const total = page.getByRole("region", { name: "Всего денег" });

  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("karman:initial-balance", "1234567"));
  await page.reload();
  await expect(available).toContainText("12 345,67 ₽");
  await expect(total).toContainText("12 345,67 ₽");
  await expect(page.getByText("У тебя пока нет ближайших планов.")).toBeVisible();
  await expect(page.getByText("У тебя пока нет накопительных карманов.")).toBeVisible();

  await page.goto("/?state=success");
  await expect(available).toContainText("20 000 ₽");
  await page.goto("/?state=error");
  await page.getByRole("link", { name: "Повторить" }).click();
  await expect(available).toContainText("12 345,67 ₽");
});

for (const width of [375, 768, 1440]) {
  test(`все состояния сохраняют мобильную оболочку на ширине ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const shellWidth = Math.min(576, width);
    const main = page.getByRole("main");
    const nav = page.getByRole("navigation", { name: "Нижняя навигация" });

    for (const state of ["loading", "empty", "error", "success"]) {
      await page.goto("/?state=" + state);
      await expect(nav).toBeVisible();
      await expect(main).toHaveCSS("row-gap", "16px");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await page.locator(".pocket-shell").boundingBox()).toMatchObject({
        width: shellWidth,
        x: (width - shellWidth) / 2,
      });
    }

    const available = await page.getByRole("region", { name: "Можно потратить" }).boundingBox();
    expect(available).not.toBeNull();
    expect(await page.getByRole("region", { name: "Всего денег" }).boundingBox()).toMatchObject({
      x: available!.x,
      width: available!.width,
      y: available!.y + available!.height + 16,
    });
  });
}
