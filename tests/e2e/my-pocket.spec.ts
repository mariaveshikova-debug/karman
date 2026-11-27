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
  await expect(page.getByText(/Пересчитываю карман/)).toHaveCount(0);
  await expect(page.getByText("Проверить серверный маршрут")).toHaveCount(0);
});
