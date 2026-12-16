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

type OllamaSettings = NonNullable<ReturnType<typeof readOllamaSettings>>;

async function requestAdvice(input: AdviceInput | ContextAdviceInput, settings: OllamaSettings, signal: AbortSignal) {
  const { url, token, model } = settings;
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
    if (!response.ok) {
      const body: unknown = response.status === 400 || response.status === 502 ? await response.json().catch(() => null) : null;
      const message = body && typeof body === "object" && "error" in body ? body.error : null;
      if (response.status === 400 && "version" in input && message === "Invalid advice input") {
        return { kind: "context-unsupported" } as const;
      }
      if (response.status === 502 && message === "Invalid Ollama response") return { kind: "invalid-response" } as const;
      if (response.status === 502 && "version" in input && message === "Ollama unavailable") {
        return { kind: "context-upstream" } as const;
      }
      return { kind: "error", status: response.status } as const;
    }
    const data: unknown = await response.json().catch(() => null);
    if (signal.aborted) return { kind: "timeout" } as const;
    if (!data || typeof data !== "object" || !("message" in data)) return { kind: "invalid-response" } as const;
    const message = data.message;
    if (!message || typeof message !== "object" || !("content" in message) || typeof message.content !== "string"
      || message.content.length > 2048) return { kind: "invalid-response" } as const;
    try {
      const text = message.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
      const value: unknown = JSON.parse(text);
      return { kind: "success", value } as const;
    } catch {
      return { kind: "invalid-response" } as const;
    }
  } catch {
    return { kind: signal.aborted ? "timeout" : "error" } as const;
  }
}

export async function requestOllamaAdvice(input: AdviceInput) {
  const settings = readOllamaSettings();
  if (!settings) return { kind: "error" } as const;
  const response = await requestAdvice(input, settings, AbortSignal.timeout(settings.timeoutMs));
  if (response.kind !== "success") return { kind: response.kind === "timeout" ? "timeout" : "error" } as const;
  const selection = validateAdviceSelection(response.value, input);
  return selection ? { kind: "success", selection } as const : { kind: "error" } as const;
}

export async function requestContextAdvice(input: ContextAdviceInput, allowLegacy = false) {
  const settings = readOllamaSettings();
  if (!settings) return { kind: "error", status: undefined } as const;
  const deadline = AbortSignal.timeout(settings.timeoutMs);
  const response = await requestAdvice(input, settings, deadline);
  if (!allowLegacy || (response.kind !== "context-unsupported" && response.kind !== "context-upstream")) return response;

  const legacy: AdviceInput = {
    outcome: input.outcome, reasons: input.reasons, options: input.options.filter((option) => option !== "buy_as_planned"),
  };
  const retry = await requestAdvice(legacy, settings, deadline);
  if (retry.kind !== "success") return response;
  const selection = validateAdviceSelection(retry.value, legacy);
  return selection ? { kind: "legacy", selection } as const : response;
}
