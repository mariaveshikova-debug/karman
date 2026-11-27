import { test, expect } from "@playwright/test";
test("серверный маршрут доступен без ключей", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true });
});
