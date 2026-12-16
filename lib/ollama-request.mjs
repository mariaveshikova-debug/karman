export const adviceReasons = /** @type {const} */ ([
  "fits_now", "exact_fit", "plan_forecast", "later_plan", "no_covered_date", "overdue_plans", "account_deficit", "no_events",
  "future_obligations", "limit_pressure", "schedule_coverage",
]);
export const adviceOptions = /** @type {const} */ ([
  "recheck", "lower_price", "check_later", "review_plans", "review_savings",
  "review_limits", "move_savings_plan",
]);

/** @typedef {{outcome: "affordable" | "risk" | "shortfall" | "blocked", reasons: (typeof adviceReasons)[number][], options: (typeof adviceOptions)[number][]}} AdviceInput */

const systemMessage = [
  "You select codes for a budgeting explanation. Return JSON only.",
  "Use exactly explanation and orderedOptions. Choose explanation from reasons.",
  "Choose 1 to 3 distinct options from options, most useful first.",
  "Prefer check_later when a later date is known. Prefer review_plans for a forecast that is blocked, depends on events, or lacks events.",
  "For a shortfall without a date, prefer lower_price or review_savings when offered. For a risk, prefer an available option that addresses the stated reason.",
  "Never produce prose, amounts, dates, additional keys, or invented codes.",
].join(" ");

/** @param {string} model @param {AdviceInput} input */
export function makeOllamaRequest(model, input) {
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

/** @param {unknown} value @returns {value is AdviceInput} */
export function isAdviceInput(value) {
  return Boolean(value && typeof value === "object" && Object.keys(value).length === 3
    && "outcome" in value && (value.outcome === "affordable" || value.outcome === "risk" || value.outcome === "shortfall" || value.outcome === "blocked")
    && "reasons" in value && allowedCodes(value.reasons, adviceReasons)
    && "options" in value && allowedCodes(value.options, adviceOptions));
}
