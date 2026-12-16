import assert from "node:assert/strict";

const requestTimeoutMs = 10_000;
const networkIssues = new Map([
  ["ENOTFOUND", "не удалось определить адрес сервера (DNS)"],
  ["EAI_AGAIN", "временный сбой DNS"],
  ["ECONNREFUSED", "сервер отклонил соединение"],
  ["ECONNRESET", "соединение с сервером прервано"],
  ["UND_ERR_SOCKET", "соединение с сервером прервано"],
]);

function expectStatus(response, expected) {
  assert.ok(response.status === expected, `ожидался HTTP ${expected}, получен HTTP ${response.status}`);
}

async function check(origin, path, verify) {
  const start = performance.now();
  const signal = AbortSignal.timeout(requestTimeoutMs);
  let response;
  try {
    response = await fetch(new URL(path, origin), {
      redirect: "manual",
      signal,
    });
    await verify(response);
    console.log(`OK ${path} · HTTP ${response.status} · ${Math.round(performance.now() - start)} ms`);
  } catch (error) {
    const reason = error instanceof assert.AssertionError ? error.message :
      signal.aborted ? `тайм-аут запроса (${requestTimeoutMs / 1000} с)` :
      networkIssues.get(error?.cause?.code) ??
        (response ? "не удалось прочитать ответ сервера" : "сетевой запрос не выполнен");
    const status = response ? ` · HTTP ${response.status}` : "";
    assert.fail(`${path}${status} · ${reason}`);
  } finally {
    if (response && !response.bodyUsed) await response.body?.cancel().catch(() => {});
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
    expectStatus(response, 200);
    assert.ok(/^application\/json\b/i.test(response.headers.get("content-type") ?? ""),
      "ожидался Content-Type application/json");
    let body;
    try {
      body = await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) assert.fail("тело ответа содержит некорректный JSON");
      throw error;
    }
    assert.ok(body?.ok === true && body.layer === "server", "в JSON ожидаются ok=true и layer=server");
  });
  await check(target, "/login", (response) => {
    expectStatus(response, 200);
    assert.ok(/^text\/html\b/i.test(response.headers.get("content-type") ?? ""),
      "ожидался Content-Type text/html");
  });
  await check(target, "/history", (response) => {
    expectStatus(response, 307);
    const location = response.headers.get("location");
    assert.ok(location, "перенаправление гостя не содержит заголовок Location");
    const redirect = URL.parse(location, target);
    assert.ok(redirect, "некорректный адрес перенаправления гостя в Location");
    assert.ok(redirect.origin === target.origin && redirect.pathname === "/login",
      "ожидалось перенаправление гостя на /login этого же приложения");
  });
} catch (error) {
  const message = error instanceof assert.AssertionError ? error.message : "не удалось запустить проверку";
  console.error(`Проверка деплоя не пройдена. ${message}`);
  process.exitCode = 1;
}
