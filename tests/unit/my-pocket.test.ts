import { expect, test } from "vitest";
import { pocketDemo } from "@/lib/my-pocket-demo";
import { calculatePocketOverview, formatRubles } from "@/lib/my-pocket";

test("доступная сумма учитывает скрытые накопления и полный резерв один раз", () => {
  expect(calculatePocketOverview(pocketDemo)).toEqual({
    total: 100_000,
    saved: 25_000,
    reserved: 55_000,
    available: 20_000,
  });
});

test.each([
  [19_874, "19 874 ₽"],
  [19_874.5, "19 874,50 ₽"],
  [19_874.05, "19 874,05 ₽"],
  [0, "0 ₽"],
])("форматирует %s ₽ как %s", (amount, expected) => {
  expect(formatRubles(amount).replace(/[\u00a0\u202f]/g, " ")).toBe(expected);
});
