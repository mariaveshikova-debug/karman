import { once } from "node:events";
import { expect, test, vi } from "vitest";
import { makeOllamaRequest } from "@/lib/ollama-request.mjs";
import { createOllamaGateway } from "../../scripts/ollama-gateway.mjs";

test("шлюз закрывает остальные пути и модели, проверяет токен и пересобирает upstream-запрос", async () => {
  const token = "x".repeat(32);
  const model = "gemma4:test";
  const forward = vi.fn().mockResolvedValue(Response.json({ message: { content: "{}" }, context: ["private"] }));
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
  } finally {
    api.close();
  }
});
