import { expect, test } from "vitest";
import fixture from "@/docs/specs/karman-advice-context-eval.json";
import { requestContextAdvice } from "@/lib/ollama";
import { isAdviceInput } from "@/lib/ollama-request.mjs";
import { evaluatePurchase } from "@/lib/purchase-check";
import { validateContextAdvice } from "@/lib/karman-advice-context";

test.each(fixture.cases)("$id", async ({ id, input: rawInput, criteria }) => {
  const input: unknown = rawInput;
  if (!isAdviceInput(input) || !("version" in input)) throw new Error("Invalid context evaluation fixture");
  const cost = Number(input.facts.purchase_cost);
  const available = Number(input.facts.free_now);
  const basic = evaluatePurchase("Оценочный сценарий", cost, available);
  const result = {
    ...basic,
    kind: input.outcome === "risk" ? "risk" as const : basic.kind,
    planning: {
      date: null, current: available, hasProjectionData: Boolean(input.facts.expected_income),
      earliestDate: typeof input.facts.later_date === "string" ? input.facts.later_date : null,
      safePrice: typeof input.facts.lower_price === "number" ? input.facts.lower_price : undefined,
      releaseAmount: typeof input.facts.release_amount === "number" ? input.facts.release_amount : undefined,
    },
  };
  const response = await requestContextAdvice(input);
  const advice = response.kind === "success" ? validateContextAdvice(response.value, input, { kind: "result", result }) : null;
  expect(advice, id).not.toBeNull();
  // These fixtures are synthetic. The qualitative criteria are reviewed separately from the contract check.
  console.log(JSON.stringify({ id, contract: "pass", criteria, advice }));
});
