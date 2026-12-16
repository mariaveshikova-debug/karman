export const adviceReasons = /** @type {const} */ ([
  "fits_now", "exact_fit", "plan_forecast", "later_plan", "no_covered_date", "overdue_plans", "account_deficit", "no_events",
  "future_obligations", "limit_pressure", "schedule_coverage",
]);
export const adviceOptions = /** @type {const} */ ([
  "recheck", "lower_price", "check_later", "review_plans", "review_savings",
  "review_limits", "move_savings_plan", "buy_as_planned",
]);

/** @typedef {{outcome: "affordable" | "risk" | "shortfall" | "blocked", reasons: (typeof adviceReasons)[number][], options: (typeof adviceOptions)[number][]}} AdviceInput */

export const adviceFactKinds = /** @type {const} */ ({
  free_now: "money", purchase_cost: "money", purchase_date: "date",
  available_on_date: "money", purchase_remainder: "money", shortfall: "money",
  horizon: "date", expected_income: "money", planned_payments: "money", reserved_payments: "money",
  next_income_date: "date", next_income_amount: "money", next_payment_date: "date", next_payment_amount: "money",
  savings_total: "money", planned_savings: "money",
  budget_month: "date", budget_limit: "money", budget_spent: "money", budget_remaining: "money", limit_headroom: "money",
  risk_date: "date", risk_shortfall: "money", coverage_end: "date",
  later_date: "date", later_remainder: "money", lower_price: "money", lower_remainder: "money",
  release_amount: "money", release_remaining_gap: "money", moved_amount: "money", moved_due_date: "date",
});

/** @typedef {keyof typeof adviceFactKinds} AdviceFact */
/** @typedef {AdviceInput & {version: "context-v1", facts: Partial<Record<AdviceFact, number | string>>}} ContextAdviceInput */

export const optionFacts = /** @type {const} */ ({
  buy_as_planned: ["purchase_cost", "purchase_remainder", "purchase_date", "available_on_date"],
  recheck: ["purchase_cost", "free_now", "shortfall", "purchase_remainder", "purchase_date", "available_on_date"],
  lower_price: ["lower_price", "lower_remainder", "purchase_cost"],
  check_later: ["later_date", "later_remainder", "expected_income", "next_income_date", "next_income_amount"],
  review_plans: ["planned_payments", "reserved_payments", "risk_date", "risk_shortfall", "next_payment_date",
    "next_payment_amount", "expected_income", "next_income_date", "coverage_end", "horizon"],
  review_savings: ["release_amount", "release_remaining_gap", "savings_total"],
  review_limits: ["limit_headroom", "budget_month", "budget_limit", "budget_spent", "budget_remaining"],
  move_savings_plan: ["moved_amount", "moved_due_date", "planned_savings", "risk_date"],
});

const contextualPrompt = [
  "Ты помогаешь пользователю Кармана решить, как позволить себе покупку. Пиши естественно по-русски, на «вы».",
  "Выбери разумное действие, объясни, что в этом бюджете определяет решение, и сравни последствия двух вариантов, если они доступны. Свяжи решение с поступлениями, платежами, сбережениями или лимитами, которые здесь действительно влияют на покупку.",
  "Все числа рассчитаны сервером. Денежные значения в копейках, даты по Москве. Никогда не считай, не подставляй числа, проценты, сроки или даты самостоятельно. Ссылайся на переданный факт точно в форме {{free_now}}. В тексте не пиши цифры, числительные с денежными или временными единицами, символы валют, ссылки, разметку и внутренние коды.",
  "В recommendation используй {{purchase_cost}} и {{free_now}}. При shortfall обязательно упомяни {{shortfall}}. При risk укажи {{risk_date}}, если он есть, или {{limit_headroom}}, если есть только запас лимитов. Скажи, какой вариант лучше и почему.",
  "outcome: affordable — доступна по известным данным, risk — доступна с риском, shortfall — нехватка, blocked — выбранную дату оценить нельзя. Не меняй исход. Ожидаемые доходы условны. Лимиты — запас для возможных трат. reserved_payments уже входят в planned_payments. budget_limit, budget_spent и budget_remaining относятся к текущему месяцу. Доходы, платежи и плановые накопления указаны по дату horizon.",
  "Сценарии: buy_as_planned — покупка по проверенным условиям, purchase_remainder — остаток на дату покупки; lower_price — более низкая цена, lower_remainder — остаток при ней на выбранный день; check_later — покупка к later_date, later_remainder — остаток на эту дату; review_savings — высвобождение резерва, release_remaining_gap — оставшаяся нехватка на самом напряжённом этапе; move_savings_plan — пересмотр срока отчисления, без обещания, что перенос решит проблему; review_plans и review_limits — проверка планов и запасов бюджета; recheck — новая проверка другой суммы или даты.",
  "Верни только JSON со строкой recommendation и сравнением options из одного или двух объектов {option, explanation}. Если в options есть хотя бы два кода, верни два разных. Расположи лучший первым. В пояснении каждого варианта сошлись хотя бы на один доступный для него факт. Допустимые ключи фактов для вариантов: " + JSON.stringify(optionFacts) + ". Если для варианта таких фактов нет, объясни, каких данных не хватает.",
  "Не обещай зачисление, не утверждай, что что-либо уже изменилось, и не предлагай платёж, кредит, перевод или действие вне переданных вариантов.",
].join(" ");

const systemMessage = [
  "You select codes for a budgeting explanation. Return JSON only.",
  "Use exactly explanation and orderedOptions. Choose explanation from reasons.",
  "Choose 1 to 3 distinct options from options, most useful first.",
  "Prefer check_later when a later date is known. Prefer review_plans for a forecast that is blocked, depends on events, or lacks events.",
  "For a shortfall without a date, prefer lower_price or review_savings when offered. For a risk, prefer an available option that addresses the stated reason.",
  "Never produce prose, amounts, dates, additional keys, or invented codes.",
].join(" ");

/** @param {string} model @param {AdviceInput | ContextAdviceInput} input */
export function makeOllamaRequest(model, input) {
  if ("version" in input) {
    const optionCount = Math.min(input.options.length, 2);
    return {
      model, stream: false, think: false,
      format: {
        type: "object", additionalProperties: false, required: ["recommendation", "options"],
        properties: {
          recommendation: { type: "string", minLength: 20, maxLength: 600 },
          options: {
            type: "array", minItems: optionCount, maxItems: optionCount,
            items: {
              type: "object", additionalProperties: false, required: ["option", "explanation"],
              properties: { option: { type: "string", enum: input.options }, explanation: { type: "string", minLength: 12, maxLength: 360 } },
            },
          },
        },
      },
      messages: [{ role: "system", content: contextualPrompt }, { role: "user", content: JSON.stringify(input) }],
      options: { temperature: 0, num_ctx: 4096, num_predict: 650 },
    };
  }
  return {
    model, stream: false, think: false,
    format: {
      type: "object", additionalProperties: false, required: ["explanation", "orderedOptions"],
      properties: {
        explanation: { type: "string", enum: input.reasons },
        orderedOptions: {
          type: "array", items: { type: "string", enum: input.options },
          minItems: 1, maxItems: Math.min(3, input.options.length),
        },
      },
    },
    messages: [{ role: "system", content: systemMessage }, { role: "user", content: JSON.stringify(input) }],
    options: { temperature: 0, num_ctx: 2048, num_predict: 160 },
  };
}

/**
 * @template {string} T
 * @param {unknown} values
 * @param {readonly T[]} allowed
 * @returns {values is T[]}
 */
function allowedCodes(values, allowed) {
  return Array.isArray(values) && values.length > 0 && values.length <= allowed.length
    && new Set(values).size === values.length && values.every((value) => allowed.includes(value));
}

/** @param {unknown} value @returns {value is AdviceInput | ContextAdviceInput} */
export function isAdviceInput(value) {
  if (!(value && typeof value === "object"
    && "outcome" in value && (value.outcome === "affordable" || value.outcome === "risk" || value.outcome === "shortfall" || value.outcome === "blocked")
    && "reasons" in value && allowedCodes(value.reasons, adviceReasons)
    && "options" in value && allowedCodes(value.options, adviceOptions))) return false;
  if (!("version" in value)) return Object.keys(value).length === 3;
  if (value.version !== "context-v1" || Object.keys(value).length !== 5 || !("facts" in value)
    || !value.facts || typeof value.facts !== "object" || Array.isArray(value.facts)
    || !Object.hasOwn(value.facts, "free_now") || !Object.hasOwn(value.facts, "purchase_cost")) return false;
  return Object.entries(value.facts).every(([key, fact]) => {
    if (!Object.hasOwn(adviceFactKinds, key)) return false;
    return adviceFactKinds[/** @type {AdviceFact} */ (key)] === "money"
      ? typeof fact === "number" && Number.isSafeInteger(fact)
      : typeof fact === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fact)
        && !fact.startsWith("0000") && new Date(fact).toJSON()?.slice(0, 10) === fact;
  });
}
