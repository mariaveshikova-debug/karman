import { expect, test } from "vitest";
import { requestContextAdvice } from "@/lib/ollama";
import { composeAdvice } from "@/lib/karman-advice-response";
import { cases, consult } from "./advice-scenarios";

test.each(cases)("$id", async (item) => {
  const consultation = consult(item);
  const response = await requestContextAdvice(consultation.input);
  if (response.kind !== "success") throw new Error(response.kind);
  const result = composeAdvice(consultation, response.value);
  console.log(JSON.stringify({ id: item.id, criteria: item.criteria, ...result }));
  expect(result.source).toBeUndefined();
});
