import assert from "node:assert/strict";

async function check(origin, path, verify) {
  const start = performance.now();
  let response;
  try {
    response = await fetch(new URL(path, origin), {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    await verify(response);
    console.log(`OK ${path} · HTTP ${response.status} · ${Math.round(performance.now() - start)} ms`);
  } catch (error) {
    const reason = error instanceof assert.AssertionError ? error.message :
      error?.name === "TimeoutError" ? "тайм-аут 10 секунд" :
      response ? "некорректный ответ" : "сетевой запрос не выполнен";
    assert.fail(`${path}: ${reason}`);
  } finally {
    if (response && !response.bodyUsed) await response.body?.cancel();
  }
}

try {
  const url = process.env.KARMAN_PRODUCTION_URL;
  assert.ok(url, "Задайте KARMAN_PRODUCTION_URL.");
  assert.ok(URL.canParse(url), "KARMAN_PRODUCTION_URL должен быть полным URL.");
  const target = new URL(url);
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
  assert.ok(target.protocol === "https:" || (target.protocol === "http:" && isLoopback),
    "Для удалённого деплоя нужен HTTPS.");
  assert.ok(!target.username && !target.password && target.pathname === "/" && !target.search && !target.hash,
    "Укажите только адрес приложения без параметров и учётных данных.");

  await check(target, "/api/health", async (response) => {
    assert.equal(response.status, 200, "Health endpoint должен вернуть HTTP 200.");
    assert.match(response.headers.get("content-type") ?? "", /^application\/json\b/i, "Ожидается JSON.");
    const body = await response.json();
    assert.ok(body?.ok === true && body.layer === "server", "Неожиданный ответ health endpoint.");
  });
  await check(target, "/login", (response) => {
    assert.equal(response.status, 200, "Страница входа должна вернуть HTTP 200.");
    assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i, "Ожидается HTML.");
  });
  await check(target, "/history", (response) => {
    assert.equal(response.status, 307, "История должна перенаправить гостя.");
    const location = response.headers.get("location");
    assert.ok(location, "Ответ должен содержать Location.");
    const redirect = new URL(location, target);
    assert.ok(redirect.origin === target.origin && redirect.pathname === "/login",
      "Гостя нужно перенаправить на /login этого же приложения.");
  });
} catch (error) {
  const message = error instanceof assert.AssertionError ? error.message :
    error instanceof Error ? error.name : "неизвестная ошибка";
  console.error(`Проверка деплоя не пройдена. ${message}`);
  process.exitCode = 1;
}
