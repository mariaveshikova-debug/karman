import { validateAdviceSelection, type AdviceInput } from "@/lib/karman-advice";
import { makeOllamaRequest, type ContextAdviceInput } from "@/lib/ollama-request.mjs";

const defaultModel = "gemma4:12b-it-qat";

export function isAdviceEnabled() {
  return process.env.KARMAN_ADVICE_ENABLED === "true";
}

export function readOllamaSettings() {
  try {
    const url = new URL(process.env.KARMAN_OLLAMA_URL ?? "http://127.0.0.1:11434/api/chat");
    const token = process.env.KARMAN_OLLAMA_TOKEN?.trim();
    const model = process.env.KARMAN_OLLAMA_MODEL?.trim() || defaultModel;
    const timeoutMs = Number(process.env.KARMAN_OLLAMA_TIMEOUT_MS ?? 30000);
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.pathname !== "/api/chat" || url.search || url.hash || url.username || url.password) return null;
    if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) return null;
    if ((!loopback && !token) || (token && !/^[A-Za-z0-9_-]{32,128}$/.test(token))) return null;
    if (!/^[\w.:-]+(?:\/[\w.:-]+)*$/.test(model) || model.length > 120) return null;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 90000) return null;
    return { url, token, model, timeoutMs };
  } catch {
    return null;
  }
}

async function requestAdvice(input: AdviceInput | ContextAdviceInput) {
  const settings = readOllamaSettings();
  if (!settings) return { kind: "error" } as const;
  const { url, token, model, timeoutMs } = settings;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      redirect: "error",
      cache: "no-store",
      signal,
      body: JSON.stringify(makeOllamaRequest(model, input)),
    });
    if (response.status === 504 || response.status === 408) return { kind: "timeout" } as const;
    if (!response.ok) return { kind: "error" } as const;
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("message" in data)) return { kind: "error" } as const;
    const message = data.message;
    if (!message || typeof message !== "object" || !("content" in message) || typeof message.content !== "string"
      || message.content.length > 2048) return { kind: "error" } as const;
    const value: unknown = JSON.parse(message.content);
    return { kind: "success", value } as const;
  } catch {
    return { kind: signal.aborted ? "timeout" : "error" } as const;
  }
}

export async function requestOllamaAdvice(input: AdviceInput) {
  const response = await requestAdvice(input);
  if (response.kind !== "success") return response;
  const selection = validateAdviceSelection(response.value, input);
  return selection ? { kind: "success", selection } as const : { kind: "error" } as const;
}

export function requestContextAdvice(input: ContextAdviceInput) {
  return requestAdvice(input);
}
