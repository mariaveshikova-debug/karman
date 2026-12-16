import { once } from "node:events";
import { expect, test, vi } from "vitest";
import { makeOllamaRequest } from "@/lib/ollama-request.mjs";
import { createOllamaGateway } from "../../scripts/ollama-gateway.mjs";
import { cases, consult } from "../evaluation/advice-scenarios";

test("шлюз закрывает остальные пути и модели, проверяет токен и пересобирает upstream-запрос", async () => {
  const token = "x".repeat(32);
  const model = "gemma4:test";
  const forward = vi.fn(async () => Response.json({ message: { content: "{}" }, context: ["private"] }));
  const api = createOllamaGateway({ token, model, forward });
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  const address = api.address();
  if (!address || typeof address === "string") throw new Error("Loopback address missing");
  const url = `http://127.0.0.1:${address.port}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const payload = makeOllamaRequest(model, { outcome: "affordable", reasons: ["fits_now"], options: ["recheck"] });
  try {
    expect((await fetch(url + "/api/tags", { headers })).status).toBe(404);
    expect((await fetch(url + "/api/chat?other=1", { method: "POST", headers })).status).toBe(404);
    expect((await fetch(url + "/api/chat", { headers })).status).toBe(405);
    expect((await fetch(url + "/api/chat", { method: "POST", body: JSON.stringify(payload) })).status).toBe(401);
    expect((await fetch(url + "/api/chat", { method: "POST", headers, body: JSON.stringify({ ...payload, model: "other" }) })).status).toBe(400);
    expect(forward).not.toHaveBeenCalled();
    const response = await fetch(url + "/api/chat", {
      method: "POST", headers,
      body: JSON.stringify({ ...payload, tools: ["untrusted"], messages: [{ role: "system", content: "usurp" }, payload.messages[1]] }),
    });
    expect(await response.json()).toEqual({ message: { content: "{}" } });
    expect(forward).toHaveBeenCalledWith("http://127.0.0.1:11434/api/chat", expect.objectContaining({
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }));
    const contextual = makeOllamaRequest(model, { version: "context-v1", outcome: "shortfall",
      reasons: ["no_covered_date"], options: ["lower_price", "recheck"],
      facts: { free_now: 120000, purchase_cost: 160000, shortfall: 40000, lower_price: 120000 },
    });
    const send = (request: unknown) => fetch(url + "/api/chat", { method: "POST", headers, body: JSON.stringify(request) });
    expect((await send(contextual)).status).toBe(200);
    expect(forward).toHaveBeenLastCalledWith("http://127.0.0.1:11434/api/chat", expect.objectContaining({
      body: JSON.stringify(contextual),
    }));
    const facts = JSON.parse(contextual.messages[1].content).facts;
    expect((await send({ ...contextual, messages: [contextual.messages[0], {
      role: "user", content: JSON.stringify({ ...JSON.parse(contextual.messages[1].content),
        facts: { ...facts, payment_title: "private" } }),
    }] })).status).toBe(400);
    for (const item of cases) {
      const decision = makeOllamaRequest(model, consult(item).input);
      expect((await send(decision)).status).toBe(200);
      expect(forward).toHaveBeenLastCalledWith("http://127.0.0.1:11434/api/chat", expect.objectContaining({
        body: JSON.stringify(decision),
      }));
    }
  } finally {
    api.close();
  }
});
