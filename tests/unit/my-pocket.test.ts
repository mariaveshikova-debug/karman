import { expect, test } from "vitest";
import { pocketDemo } from "@/lib/my-pocket-demo";
import { calculatePocketOverview } from "@/lib/my-pocket";

test("доступная сумма учитывает скрытые накопления и полный резерв один раз", () => {
  expect(calculatePocketOverview(pocketDemo)).toEqual({
    total: 100_000,
    saved: 25_000,
    reserved: 55_000,
    available: 20_000,
  });
});
