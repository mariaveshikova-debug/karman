import { expect, test } from "@playwright/test";

test.describe("нижняя навигация на смартфоне", () => {
  test.use({ isMobile: true, hasTouch: true });

  for (const viewport of [
    { width: 375, height: 640 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    test(`видна при прокрутке на ${viewport.width} × ${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");

      const nav = page.getByRole("navigation", { name: "Нижняя навигация" });
      const main = page.getByRole("main");
      const lastHeading = main.getByRole("heading", { name: "Совет Кармана" });
      const navBottom = () => nav.evaluate((element) => element.getBoundingClientRect().bottom);

      await expect(nav).toBeInViewport({ ratio: 1 });
      expect(await navBottom()).toBeCloseTo(viewport.height, 0);
      expect(await main.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0);

      await main.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect(lastHeading).toBeInViewport({ ratio: 1 });
      expect(await navBottom()).toBeCloseTo(viewport.height, 0);
      expect(await lastHeading.evaluate((element) => element.getBoundingClientRect().bottom))
        .toBeLessThan(await nav.evaluate((element) => element.getBoundingClientRect().top));

      await nav.getByRole("link", { name: "Записать" }).click();
      await expect(page.getByRole("heading", { name: "Записать расход" })).toBeVisible();
      const submit = page.getByRole("button", { name: "Записать расход" });
      await submit.scrollIntoViewIfNeeded();
      await expect(submit).toBeInViewport({ ratio: 1 });
      expect(await submit.evaluate((element) => element.getBoundingClientRect().bottom))
        .toBeLessThan(await nav.evaluate((element) => element.getBoundingClientRect().top));
    });
  }

  test("на системных отступах остаются фон панели и свободное место вокруг кнопок", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top: 24, bottom: 34, left: 20, right: 20 },
    });
    await page.goto("/");

    await expect(page.locator("meta[name=viewport]")).toHaveAttribute("content", /viewport-fit=cover/);
    const nav = page.getByRole("navigation", { name: "Нижняя навигация" });
    await expect(nav).toHaveCSS("padding-bottom", "34px");
    await expect(nav).toHaveCSS("padding-left", "20px");
    await expect(nav).toHaveCSS("padding-right", "20px");
    expect(await page.getByRole("main").evaluate((element) => element.getBoundingClientRect().top)).toBe(24);
    expect(await nav.evaluate((element) => element.getBoundingClientRect().bottom)).toBeCloseTo(844, 0);
  });
});

test("на широком экране навигация остаётся после контента", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");

  const nav = page.getByRole("navigation", { name: "Нижняя навигация" });
  const main = page.getByRole("main");
  await expect(main).toHaveCSS("overflow-y", "visible");
  await expect(nav).not.toBeInViewport();
  await nav.scrollIntoViewIfNeeded();
  await expect(nav).toBeInViewport({ ratio: 1 });
  expect(await nav.evaluate((element) => element.getBoundingClientRect().top))
    .toBeCloseTo(await main.evaluate((element) => element.getBoundingClientRect().bottom), 0);
});
