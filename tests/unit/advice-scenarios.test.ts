import { expect, test } from "vitest";
import { composeAdvice } from "@/lib/karman-advice-response";
import { isAdviceInput, makeOllamaRequest } from "@/lib/ollama-request.mjs";
import { cases, consult } from "../evaluation/advice-scenarios";

const example = consult(cases[0]);
const reply = {
  preferred: "check_later",
  recommendation: "Дождитесь фактического дохода. При покупке сейчас даже скидка оставит только деньги на ближайший платёж.",
  comparisons: {
    check_later: "Придётся подождать, зато не пострадают ни платёж, ни взнос на цель.",
    lower_price: "Скидка позволит купить раньше, но оставит вас без подушки на непредвиденные траты.",
    review_savings: "Если срок важнее, можно отложить достижение цели ради покупки.",
  },
};

test.each(cases)("$id — передаются только вычисленные факты, исходные данные сохранены", (item) => {
  const before = structuredClone(item);
  const { input, scenarios } = consult(item);
  const request = makeOllamaRequest("gemma4:12b-it-qat", input);
  expect(isAdviceInput(input)).toBe(true);
  expect(input.version).toBe("context-v2");
  expect(JSON.parse(request.messages[1].content)).toEqual(input);
  expect(request.messages[1].content).not.toMatch(/[а-яё]|trip|card|study/iu);
  expect(Buffer.byteLength(JSON.stringify(request))).toBeLessThan(8192);
  expect(input.options).toEqual(scenarios.map(({ code }) => code));
  expect(scenarios.every((entry) => entry.evidence.length > 20)).toBe(true);
  expect(item).toEqual(before);
});

test("защита платежа сверх текущей нехватки, аренда учтена один раз, доход и взнос условны", () => {
  expect(example.input.options).toEqual(["check_later", "lower_price", "review_savings"]);
  expect(example.input.facts).toMatchObject({
    balance: 4_500_000, free_now: 1_600_000, purchase_cost: 1_800_000, shortfall: 200_000,
    protected_gap: 300_000, release_amount: 300_000, lower_price: 1_500_000, lower_remainder: 100_000,
    price_cut: 300_000, lower_minimum: 0, later_date: "2026-12-21", later_remainder: 1_700_000,
    until_income: 2_200_000, until_unreserved: 100_000, until_contributions: 200_000,
    reserved_now: 1_800_000, release_saved: 800_000, release_after: 500_000, release_goal: 2_500_000,
  });
  const result = composeAdvice(example, reply);
  expect(result.source).toBeUndefined();
  expect(result.advice.explanation).toContain(reply.recommendation);
  expect(result.advice.explanation).toContain("Домашний интернет");
  expect(result.advice.options[2].href).toBe("/pockets/trip");
  expect(result.advice.options[2].evidence).toContain("На поездку");
  expect(result.advice.options[2].evidence).toContain("не хватает запланированных");
});

test("покупка доступна с запасом, нехватка одной копейки и точное равенство", () => {
  expect(consult(cases[1]).input.facts.minimum_after).toBe(400_000);
  expect(consult(cases[2]).input.facts).toMatchObject({ price_cut: 1, lower_minimum: 0 });
  expect(consult({ ...cases[2], cost: 249_999 }).input.options).toEqual(["buy_as_planned"]);
  expect(consult(cases[3]).input.facts).toMatchObject({ later_remainder: 250_000, until_income: 600_000 });
});

test("при освобождении денег из нескольких долей срок смещается только по реальным взносам", () => {
  const item = structuredClone(cases[4]);
  item.snapshot.accounts[0].saved_kopecks -= 150_000;
  item.snapshot.accounts[0].balance_kopecks -= 150_000;
  item.snapshot.accounts.push({ id: "cash", name: "Наличные", balance_kopecks: 150_000, saved_kopecks: 150_000, reserved_kopecks: 0 });
  item.snapshot.allocations = ["card", "cash"].map((account_id) => ({ account_id, pocket_id: "trip", saved_kopecks: 150_000 }));
  expect(consult(item).input.facts).toMatchObject({
    release_amount: 200_000, release_goal_before: "2026-12-21", release_goal_after: "2027-01-21",
  });
  item.snapshot.allocations.pop();
  expect(consult(item).input.options).not.toContain("review_savings");
  expect(consult({ ...cases[4], cost: 1_000_000 }).input.options).not.toContain("review_savings");
});

test("не предлагаем отменить обязательства, тратить резерв или назначать дату по просрочке", () => {
  expect(consult(cases[5]).input.facts).toMatchObject({ recurring_payments: 400_000, risk_shortfall: 150_000, lower_price: 550_000 });
  for (const item of cases.slice(6, 8)) {
    const { input } = consult(item);
    expect(input.options).toEqual(["review_plans"]);
    expect(input.facts.later_date).toBeUndefined();
  }
});

test("разовый взнос можно сократить только при подтверждённом эффекте к нужному дню", () => {
  const item = structuredClone(cases[8]);
  expect(consult(item).input.facts).toMatchObject({ contribution_cut: 150_000, contribution_after: 150_000 });
  item.snapshot.plans[0].schedule_id = "schedule";
  expect(consult(item).input.options).not.toContain("move_savings_plan");
  delete item.snapshot.plans[0].schedule_id;
  expect(consult({ ...item, cost: 750_000 }).input.options).not.toContain("move_savings_plan");
});

test("лимит не вычитается из текущего остатка, но ограничивает альтернативную цену", () => {
  const item = structuredClone(cases[2]);
  item.snapshot.limits = [{ id: "food", category_id: "food", category: "Еда", limit_kopecks: 100_000, spent_kopecks: 20_000 }];
  expect(consult(item).input.facts).toMatchObject({ free_now: 249_999, lower_price: 169_999, limit_headroom: 80_000 });
});

test("поступление после даты покупки не входит в пояснение доступности", () => {
  const item = structuredClone(cases[3]);
  item.snapshot.plans.push({ ...item.snapshot.plans[0], id: "later", due_on: "2026-12-28" });
  const { scenarios } = consult({ ...item, date: "2026-12-21" });
  expect(scenarios[0].evidence).toMatch(/Если поступит 6\s000/);
  expect(scenarios[0].evidence).not.toMatch(/12\s000/);
});

test("по просроченному плану и дефициту на отдельном счёте не рекомендуем менять резервы", () => {
  const item = structuredClone(cases[0]);
  item.snapshot.plans[0].amount_kopecks = 600_000;
  item.snapshot.plans[0].account_id = "cash";
  const result = consult(item);
  expect(result.input.options).toEqual(["review_plans"]);
  expect(result.scenarios[0].evidence).toContain("Наличные");
  expect(result.input.facts.release_amount).toBeUndefined();
  expect(result.input.facts.lower_price).toBeUndefined();
});

test.each(["Внесите 100 ₽.", "Платёж точно поступит в пятницу.", "Откройте https://example.org.", "Возьмите кредит на недостающую сумму."])(
  "сомнительный фрагмент отбрасывается отдельно — %s", (extra) => {
    const result = composeAdvice(example, { ...reply, comparisons: { ...reply.comparisons, lower_price: reply.comparisons.lower_price + extra } });
    expect(result.source).toBe("mixed");
    expect(result.advice.explanation).toContain(reply.recommendation);
    expect(result.advice.options[1].explanation).toBeUndefined();
    expect(result.advice.options[1].evidence).toMatch(/15\s000/);
  },
);

test("не выдаём выбор старых кодов и неподтверждённое действие за совет модели", () => {
  for (const value of [null, { explanation: "later_plan", orderedOptions: ["review_plans"] },
    { ...reply, preferred: "borrow" }, { ...reply, href: "/admin" }]) {
    const result = composeAdvice(example, value);
    expect(result.source).toBe("calculation");
    expect(result.advice.options).toHaveLength(3);
    expect(result.advice.explanation).toContain("интернет");
  }
});

test("ошибки смысла из первого прогона не переходят в интерфейс", () => {
  for (const [i, recommendation] of [
    [3, "Снижение цены не покроет необходимую разницу."],
    [6, "Наличие просроченных платежей блокирует возможность покупки."],
    [7, "Без корректировки обязательств покупка приведет к значительному дефициту бюджета."],
    [4, "Это потребует отказа от части функционала или качества."],
  ] as const) {
    const c = consult(cases[i]);
    const result = composeAdvice(c, { preferred: c.input.options[0], recommendation, comparisons: {} });
    expect(result.advice.explanation).not.toContain(recommendation);
    expect(result.source).toBe("calculation");
  }
  const c = consult(cases[8]);
  const recommendation = "Вам лучше уменьшить разовый взнос на одну из целей, чтобы высвободить средства для покупки.";
  expect(composeAdvice(c, { preferred: "move_savings_plan", recommendation, comparisons: {} }).advice.explanation).toContain(recommendation);
});

test("цену можно заменить ссылкой на проверенный предел, скидку и неизвестные суммы нельзя", () => {
  const c = consult(cases[5]);
  const response = (recommendation: string) => composeAdvice(c, { preferred: "lower_price", recommendation,
    comparisons: { lower_price: "Придётся поискать скидку, зато хватит на оплату жилья." } });
  const ok = response("Поищите цену ниже 550000, чтобы сохранить возможность оплатить обязательства.");
  expect(ok.advice.explanation).toContain("ниже расчётного предела");
  expect(ok.advice.explanation).not.toContain("550000");
  for (const bad of ["цену ниже 550001", "скидку выше 550000", "цену ниже 550000 рублей"]) {
    expect(response("Поищите " + bad + ", чтобы сохранить запас на жизнь.").source).toBe("mixed");
  }
});

test("сохраняем самостоятельное обоснование перед ошибочным утверждением", () => {
  const first = "Поищите более дешёвый вариант, чтобы сохранить средства на платёж.";
  const result = composeAdvice(example, { ...reply, recommendation: first + " Иначе баланс станет отрицательным и наступит неплатежеспособность." });
  expect(result.source).toBe("mixed");
  expect(result.advice.explanation).toContain(first);
  expect(result.advice.explanation).not.toContain("отрицательным");
});
