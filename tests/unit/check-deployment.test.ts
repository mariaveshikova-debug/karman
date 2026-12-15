import { execFile } from "node:child_process";
import { createServer, type RequestListener, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const script = fileURLToPath(new URL("../../scripts/check-deployment.mjs", import.meta.url));
const marker = "private-test-value";

function healthy(path: string | undefined, response: ServerResponse) {
  if (path === "/api/health") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ok: true, layer: "server" }));
    return;
  }
  if (path === "/login") {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<h1>Вход</h1>");
    return;
  }
  response.writeHead(307, { location: "/login" });
  response.end();
}

async function runCheck(handler: RequestListener) {
  const server = createServer(handler);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Сервер проверки не запущен.");
    return await new Promise<{ code: number | string; output: string }>((resolve) => {
      execFile(process.execPath, [script], {
        env: { ...process.env, KARMAN_PRODUCTION_URL: `http://127.0.0.1:${address.port}` },
        timeout: 14_000,
      }, (error, stdout, stderr) => {
        resolve({ code: error?.code ?? 0, output: stdout + stderr });
      });
    });
  } finally {
    server.close();
  }
}

test("smoke проверяет три маршрута", async () => {
  const result = await runCheck((request, response) => healthy(request.url, response));
  expect(result.code).toBe(0);
  expect(result.output).toContain("OK /api/health · HTTP 200");
  expect(result.output).toContain("OK /login · HTTP 200");
  expect(result.output).toContain("OK /history · HTTP 307");
});

test.each([
  {
    path: "/login",
    respond(response: ServerResponse) {
      response.writeHead(503, { "content-type": `text/${marker}` });
      response.end(marker);
    },
    diagnostic: "ожидался HTTP 200, получен HTTP 503",
  },
  {
    path: "/api/health",
    respond(response: ServerResponse) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(`{"${marker}":`);
    },
    diagnostic: "тело ответа содержит некорректный JSON",
  },
  {
    path: "/api/health",
    respond(response: ServerResponse) {
      response.writeHead(200, { "content-type": `text/${marker}` });
      response.end(marker);
    },
    diagnostic: "ожидался Content-Type application/json",
  },
  {
    path: "/history",
    respond(response: ServerResponse) {
      response.writeHead(307, { location: `https://example.invalid/login?value=${marker}` });
      response.end();
    },
    diagnostic: "ожидалось перенаправление гостя на /login этого же приложения",
  },
  {
    path: "/history",
    respond(response: ServerResponse) {
      response.writeHead(307, { location: `http://[invalid${marker}` });
      response.end();
    },
    diagnostic: "некорректный адрес перенаправления гостя в Location",
  },
  {
    path: "/api/health",
    respond(response: ServerResponse) {
      response.destroy();
    },
    diagnostic: "соединение с сервером прервано",
  },
])("smoke показывает безопасную причину сбоя: $diagnostic", async ({ path, respond, diagnostic }) => {
  const result = await runCheck((request, response) => {
    if (request.url === path) respond(response);
    else healthy(request.url, response);
  });
  expect(result.code).toBe(1);
  expect(result.output).toContain(path);
  expect(result.output).toContain(diagnostic);
  expect(result.output).not.toContain(marker);
  expect(result.output).not.toContain("http://127.0.0.1");
});

test("smoke сообщает о тайм-ауте", async () => {
  const result = await runCheck(() => {});
  expect(result.code).toBe(1);
  expect(result.output).toContain("/api/health · тайм-аут запроса (10 с)");
}, 15_000);
