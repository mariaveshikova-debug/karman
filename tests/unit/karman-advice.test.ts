import { afterEach, expect, test, vi } from "vitest";
import cases from "@/docs/specs/karman-advice-eval.json";
import riskCases from "@/docs/specs/karman-advice-eval-v3.json";
import recurringCases from "@/docs/specs/karman-advice-eval-v4.json";
import { getAdviceInput, renderAdvice, validateAdviceSelection } from "@/lib/karman-advice";
import { isAdviceInput } from "@/lib/ollama-request.mjs";
import { readOllamaSettings, requestOllamaAdvice } from "@/lib/ollama";
import type { PurchaseResult } from "@/lib/purchase-check";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test.each([...cases.cases, ...riskCases.cases, ...recurringCases.cases])("контракт $id принимает ожидаемый ответ и отклоняет лишний текст", ({ input, expected }) => {
  if (!isAdviceInput(input)) throw new Error("Invalid evaluation fixture");
  const selection = { explanation: expected.explanation, orderedOptions: [expected.firstAmong[0]] };
  expect(validateAdviceSelection(selection, input)).toEqual(selection);
  expect(validateAdviceSelection({ ...selection, text: "Заплатите 1000 ₽" }, input)).toBeNull();
  expect(validateAdviceSelection({ ...selection, orderedOptions: [...selection.orderedOptions, ...selection.orderedOptions] }, input)).toBeNull();
  expect(validateAdviceSelection({ ...selection, orderedOptions: ["borrow_money"] }, input)).toBeNull();
});

test("модель получает только коды, а сумма и дата появляются после её ответа", async () => {
  const result: PurchaseResult = {
    title: "Личный товар", kind: "shortfall", availableKopecks: 250000, costKopecks: 400000, differenceKopecks: 150000,
    planning: { date: null, current: 250000, earliestDate: "2026-12-20", hasProjectionData: true },
  };
  const subject = { kind: "result", result } as const;
  const input = getAdviceInput(subject, true);
  const fetchMock = vi.fn().mockResolvedValue(Response.json({
    message: { content: JSON.stringify({ explanation: "later_plan", orderedOptions: ["check_later", "lower_price"] }) },
  }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("KARMAN_OLLAMA_URL", "https://gateway.example.invalid/api/chat");
  vi.stubEnv("KARMAN_OLLAMA_MODEL", "gemma4:test");
  vi.stubEnv("KARMAN_OLLAMA_TOKEN", "a".repeat(32));
  const response = await requestOllamaAdvice(input);
  expect(response.kind).toBe("success");
  if (response.kind !== "success") return;
  const request = fetchMock.mock.calls[0][1];
  const remote = JSON.parse(JSON.parse(request.body).messages[1].content);
  expect(remote).toEqual({ outcome: "shortfall", reasons: ["later_plan"],
    options: ["check_later", "lower_price", "review_plans", "review_savings", "recheck"] });
  expect(request.body).not.toContain(result.title);
  expect(request.body).not.toContain(result.planning?.earliestDate);
  expect(request.redirect).toBe("error");
  expect(renderAdvice(response.selection, subject).options.map(({ text }) => text)).toEqual([
    "Открыть планы и сверить срок до 20.12.2026", "Проверить вариант до 2 500 ₽",
  ]);
});

test("HTTP вне loopback и HTTPS без токена отклоняются до вызова сети", () => {
  vi.stubEnv("KARMAN_OLLAMA_TOKEN", "");
  vi.stubEnv("KARMAN_OLLAMA_URL", "http://gateway.example.invalid/api/chat");
  expect(readOllamaSettings()).toBeNull();
  vi.stubEnv("KARMAN_OLLAMA_URL", "https://gateway.example.invalid/api/chat");
  expect(readOllamaSettings()).toBeNull();
});

test("ошибки транспорта, таймаут и ответ с числами не показываются как совет", async () => {
  vi.stubEnv("KARMAN_OLLAMA_URL", "http://127.0.0.1:11434/api/chat");
  vi.stubEnv("KARMAN_OLLAMA_TOKEN", "");
  vi.stubGlobal("fetch", vi.fn()
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(new Response(null, { status: 504 }))
    .mockResolvedValueOnce(Response.json({ message: { content: '{"explanation":"fits_now","orderedOptions":[100]}' } })));
  const input = { outcome: "affordable", reasons: ["fits_now"], options: ["recheck"] } as const;
  const payload = { ...input, reasons: [...input.reasons], options: [...input.options] };
  await expect(requestOllamaAdvice(payload)).resolves.toEqual({ kind: "error" });
  await expect(requestOllamaAdvice(payload)).resolves.toEqual({ kind: "timeout" });
  await expect(requestOllamaAdvice(payload)).resolves.toEqual({ kind: "error" });
});

test("превышение серверного времени ожидания отменяет запрос Ollama", async () => {
  vi.stubEnv("KARMAN_OLLAMA_URL", "http://127.0.0.1:11434/api/chat");
  vi.stubEnv("KARMAN_OLLAMA_TOKEN", "");
  vi.stubEnv("KARMAN_OLLAMA_TIMEOUT_MS", "1000");
  vi.stubGlobal("fetch", (_url: URL, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  await expect(requestOllamaAdvice({ outcome: "affordable", reasons: ["fits_now"], options: ["recheck"] }))
    .resolves.toEqual({ kind: "timeout" });
});
