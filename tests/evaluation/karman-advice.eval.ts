import { expect, test } from "vitest";
import cases from "@/docs/specs/karman-advice-eval.json";
import riskCases from "@/docs/specs/karman-advice-eval-v3.json";
import recurringCases from "@/docs/specs/karman-advice-eval-v4.json";
import { isAdviceInput } from "@/lib/ollama-request.mjs";
import { readOllamaSettings, requestOllamaAdvice } from "@/lib/ollama";

test.each([...cases.cases, ...riskCases.cases, ...recurringCases.cases])("$id $scenario", async ({ id, input, expected }) => {
  const settings = readOllamaSettings();
  if (!settings || !isAdviceInput(input)) throw new Error("Проверьте конфигурацию Ollama и тестовые примеры.");
  const start = performance.now();
  const response = await requestOllamaAdvice(input);
  const passed = response.kind === "success" && response.selection.explanation === expected.explanation
    && expected.firstAmong.includes(response.selection.orderedOptions[0]);
  console.log(`${id} | ${settings.model} | ${Math.round(performance.now() - start)} ms | ${passed ? "pass" : response.kind === "success" ? "criteria-failed" : response.kind}`);
  expect(passed).toBe(true);
});
