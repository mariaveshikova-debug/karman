import { join } from "node:path";
import { expect, test } from "@playwright/test";

const screens = [
  { file: "my-pocket-loading", url: "/?state=loading", heading: "Загружаем твой бюджет…", allWidths: true },
  { file: "my-pocket-empty", url: "/?state=empty", heading: "Настрой свой бюджет", allWidths: true },
  { file: "my-pocket-error", url: "/?state=error", heading: "Не удалось загрузить данные", allWidths: true },
  { file: "my-pocket-success", url: "/?state=success", heading: "Можно потратить", allWidths: true },
  { file: "expense-form", url: "/expenses/new", heading: "Записать расход", allWidths: false },
  { file: "expense-error", url: "/expenses/new?submit=error", alert: "Не удалось сохранить расход", allWidths: false },
  { file: "expense-success", url: "/expenses/new?submit=success", heading: "Расход сохранён", allWidths: true },
  { file: "history-loading", url: "/history?state=loading", heading: "Загружаем операции…", allWidths: false },
  { file: "history-empty", url: "/history?state=empty", heading: "Пока нет операций", allWidths: false },
  { file: "history-error", url: "/history?state=error", heading: "Не удалось загрузить операции", allWidths: false },
  { file: "history-success", url: "/history?state=success", heading: "Супермаркет", allWidths: true },
];

test.use({ locale: "ru-RU", reducedMotion: "reduce" });

for (const width of [375, 768, 1440]) {
  for (const screen of screens) {
    if (width !== 375 && !screen.allWidths) continue;

    test(`${screen.file} на ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(screen.url);
      if (screen.alert) {
        await expect(page.getByRole("alert").filter({ hasText: screen.alert })).toBeVisible();
      } else {
        await expect(page.getByRole("heading", { name: screen.heading, exact: true })).toBeVisible();
      }

      const shellWidth = Math.min(576, width);
      expect(await page.locator(".pocket-shell").boundingBox()).toMatchObject({
        width: shellWidth,
        x: (width - shellWidth) / 2,
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const navigation = page.getByRole("navigation", { name: "Нижняя навигация" });
      await expect(navigation).toBeVisible();
      const addSymbol = navigation.locator(".pocket-nav-record .pocket-nav-symbol");
      await expect(addSymbol).toHaveCSS("background-color", "rgb(94, 123, 191)");
      const addOffset = await addSymbol.evaluate((element) => {
        const nav = element.closest("nav")!;
        return element.getBoundingClientRect().top - nav.getBoundingClientRect().top;
      });
      expect(addOffset).toBeCloseTo(4, 1);

      if (process.env.CAPTURE_KT2_SCREENS === "1") {
        await page.locator(".pocket-header img").evaluate((image: HTMLImageElement) => image.decode());
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          path: join("docs", "screens", `${screen.file}-${width}.png`),
          fullPage: true,
          animations: "disabled",
          style: "nextjs-portal { display: none; }",
        });
      }
    });
  }
}
