import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { isAdviceInput, makeOllamaRequest } from "../lib/ollama-request.mjs";

const endpoint = "http://127.0.0.1:11434/api/chat";
const maxRequestBytes = 8192;
const authHash = (value) => createHash("sha256").update(value).digest();

export function createOllamaGateway({ token, model, forward = fetch, timeoutMs = 90000 }) {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token ?? "")) throw new Error("Set a high-entropy KARMAN_OLLAMA_TOKEN before starting.");
  if (!model || model.length > 120 || !/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(model)) throw new Error("Invalid KARMAN_OLLAMA_MODEL.");
  const expected = authHash(`Bearer ${token}`);
  let busy = false;

  return createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (request, response) => {
    const send = (status, data, headers = {}) => response.writeHead(status, {
      "Cache-Control": "no-store", "Content-Type": "application/json", ...headers,
    }).end(JSON.stringify(data));

    if (request.url !== "/api/chat") return send(404, { error: "Not found" });
    if (request.method !== "POST") return send(405, { error: "Method not allowed" }, { Allow: "POST" });
    if (!timingSafeEqual(authHash(request.headers.authorization ?? ""), expected)) {
      return send(401, { error: "Unauthorized" }, { "WWW-Authenticate": "Bearer" });
    }
    if (request.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return send(415, { error: "Expected application/json" });
    }
    if (Number(request.headers["content-length"]) > maxRequestBytes) return send(413, { error: "Request too large" });

    let input;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > maxRequestBytes) {
          request.resume();
          return send(413, { error: "Request too large" });
        }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (body?.model !== model || body.messages?.length !== 2 || body.messages[1]?.role !== "user") {
        return send(400, { error: "Invalid advice request" });
      }
      input = JSON.parse(body.messages[1].content);
      if (!isAdviceInput(input)) return send(400, { error: "Invalid advice input" });
    } catch {
      return send(400, { error: "Invalid JSON" });
    }

    if (busy) return send(429, { error: "Another advice request is in progress" }, { "Retry-After": "3" });
    busy = true;
    const timeout = AbortSignal.timeout(timeoutMs);
    const disconnected = new AbortController();
    response.on("close", () => { if (!response.writableFinished) disconnected.abort(); });
    try {
      const upstream = await forward(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(makeOllamaRequest(model, input)),
        redirect: "error",
        signal: AbortSignal.any([timeout, disconnected.signal]),
      });
      if (upstream.status === 408 || upstream.status === 504) return send(504, { error: "Advice timed out" });
      if (!upstream.ok) return send(502, { error: "Ollama unavailable" });
      const data = await upstream.json();
      const content = data?.message?.content;
      if (typeof content !== "string" || content.length > 2048) return send(502, { error: "Invalid Ollama response" });
      return send(200, { message: { content } });
    } catch {
      if (!response.destroyed) send(timeout.aborted ? 504 : 502, { error: timeout.aborted ? "Advice timed out" : "Ollama unavailable" });
    } finally {
      busy = false;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createOllamaGateway({
    token: process.env.KARMAN_OLLAMA_TOKEN,
    model: process.env.KARMAN_OLLAMA_MODEL || "gemma4:12b-it-qat",
  });
  server.listen(11435, "127.0.0.1", () => console.log("Ollama advice gateway: http://127.0.0.1:11435/api/chat"));
}
