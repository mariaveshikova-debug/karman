import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkPurchase } from "@/app/purchase-check/actions";

const { requireRepository, readBudget, redirect } = vi.hoisted(() => ({
  requireRepository: vi.fn(),
  readBudget: vi.fn(),
  redirect: new Error("session redirect"),
}));

vi.mock("@/lib/supabase/server", () => ({ requireExpenseRepository: requireRepository }));
vi.mock("next/navigation", () => ({
  unstable_rethrow(error: unknown) {
    if (error === redirect) throw error;
  },
}));

function purchase(amount: string, title = " Наушники ") {
  const form = new FormData();
  form.set("title", title);
  form.set("amount", amount);
  return checkPurchase({ kind: "initial" }, form);
}

describe("Проверка покупки", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    requireRepository.mockResolvedValue({ readBudget });
    readBudget.mockResolvedValue({ has_accounts: true, total_kopecks: 250_050 });
  });

  it("сохраняет копейки и считает точное совпадение положительным результатом", async () => {
    await expect(purchase("2\u202f500,50")).resolves.toEqual({
      kind: "result",
      result: {
        kind: "affordable",
        title: "Наушники",
        costKopecks: 250_050,
        availableKopecks: 250_050,
        differenceKopecks: 0,
      },
    });
  });

  it("при повторной проверке читает актуальный остаток и показывает недостающую копейку", async () => {
    readBudget.mockResolvedValueOnce({ has_accounts: true, total_kopecks: 250_049 });
    await expect(purchase("2500.50")).resolves.toMatchObject({
      kind: "result",
      result: { kind: "shortfall", availableKopecks: 250_049, differenceKopecks: 1 },
    });
    await expect(purchase("2500.49")).resolves.toMatchObject({
      kind: "result",
      result: { kind: "affordable", availableKopecks: 250_050, differenceKopecks: 1 },
    });
    expect(readBudget).toHaveBeenCalledTimes(2);
  });

  it.each(["", "0", "-1", "1.002", "2,5 тыс.", "1000000000"])(
    "показывает валидацию и не запрашивает бюджет при стоимости %j",
    async (amount) => {
      await expect(purchase(amount, "   ")).resolves.toMatchObject({
        kind: "invalid",
        errors: { amount: expect.any(String), title: expect.any(String) },
      });
      expect(readBudget).not.toHaveBeenCalled();
    },
  );

  it("различает отсутствие счетов и доступный остаток в ноль копеек", async () => {
    readBudget
      .mockResolvedValueOnce({ has_accounts: false, total_kopecks: 0 })
      .mockResolvedValueOnce({ has_accounts: true, total_kopecks: 0 });
    await expect(purchase("0,01")).resolves.toEqual({ kind: "empty" });
    await expect(purchase("0,01")).resolves.toMatchObject({
      kind: "result",
      result: { kind: "shortfall", differenceKopecks: 1 },
    });
  });

  it("после ошибки читает Supabase заново", async () => {
    readBudget.mockRejectedValueOnce(new Error("network"));
    await expect(purchase("1")).resolves.toEqual({ kind: "error" });
    await expect(purchase("1")).resolves.toMatchObject({ kind: "result" });
    expect(readBudget).toHaveBeenCalledTimes(2);
  });

  it("пропускает перенаправление доступа, не превращая его в ошибку бюджета", async () => {
    requireRepository.mockRejectedValueOnce(redirect);
    await expect(purchase("1")).rejects.toBe(redirect);
    expect(readBudget).not.toHaveBeenCalled();
  });
});
