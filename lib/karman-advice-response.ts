import type { AdviceText } from "@/lib/karman-advice";
import type { Consultation } from "@/lib/karman-advice-scenarios";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Quantities, dates, links and names are added by the server, never interpolated from prose.
function prose(value: unknown, min: number, max: number, consultation: Consultation, option?: string) {
  if (typeof value !== "string" || value.length > max) return;
  const { facts, options, outcome } = consultation.input;
  let text = value.normalize("NFKC").replace(/\s+/gu, " ").trim();
  // Only a reference to the verified price ceiling can be made relative.
  // A discount and the ceiling are distinct amounts. Never exchange their roles.
  if (option === "lower_price" && typeof facts.lower_price === "number") {
    text = text.replace(/(цен[уаы] ниже) (\d+)(?=,|\.(?: |$)|$)/giu,
      (original, prefix, digits) => digits === String(facts.lower_price) ? prefix + " расчётного предела" : original);
  }
  if (option === "check_later" && facts.later_date && facts.until_income) {
    text = text.replace(/отложена на несколько дней/giu, "отложена до поступления денег");
  }
  if (text.length < min || text.length > max || !/^[а-яё ,.!?—–…:«»„“”()\-]+$/iu.test(text)) return;
  if (/(?:(?<!не )гарантирован|точно (?:поступ|прид|хват)|уже (?:записал|оплатил|отложил|перев[её]л)|рубл|копе[йе]|процент|тысяч|миллион|кредит|займ(?![её]т)|за[её]м|в долг|рассроч|ссылк|автоматически|отмените плат[её]ж)/iu.test(text)) return;
  if (/(?<!\p{L})(?:январ|феврал|март|апрел|ма[йяе]|июн|июл|август|сентябр|октябр|ноябр|декабр|понедельник|вторник|сред[уаы]|четверг|пятниц|суббот|воскресень|завтра|послезавтра|недел|один(?!\s+из)|одну(?!\s+из)|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|сотн|вдвое|половин)/iu.test(text)) return;
  if (/баланс\p{L}* отрицательн|отрицательн\p{L}* баланс|неплат[её]жеспособност/iu.test(text)) return;
  if (facts.overdue_date && /(?:не поступил|не приш[её]л|не оплачен|не внес[её]н|не выполнен)/iu.test(text)) return;
  if (!facts.later_date && facts.today === facts.purchase_date && /не состоится в срок/iu.test(text)) return;
  if (option === "buy_as_planned" && facts.purchase_date !== facts.today && /прямо сейчас|купить сейчас|покупку сейчас/iu.test(text)) return;
  if (outcome !== "affordable" && /(?<!не )(?:можете|можно|советую|стоит) (?:смело )?(?:купить|покупать) (?:прямо )?сейчас/iu.test(text)) return;
  if (!facts.expected_income && !facts.next_income_date && /(?:когда|после того как) (?:прид|поступ)|ближайш\p{L}* (?:доход|зарплат)/iu.test(text)) return;
  if (/функционал|качеств[ао]|характеристик|несколько (?:дней|месяцев)/iu.test(text)) return;
  if (options.includes("lower_price") && /(?:снижени|уменьшени|скидк).{0,55}не (?:покроет|хватит|поможет|позволит)/iu.test(text)) return;
  if (facts.overdue_income && /просроченн\p{L}* (?:плат[её]ж|расход)|задолжен|график плат[её]ж/iu.test(text)) return;
  if (options.length === 1 && options[0] === "review_plans" &&
      /(?:изменени|перенос|корректировк|отмен|пересмотр)\p{L}* (?:графика|обязательств|платежей)/iu.test(text)) return;
  if (!options.includes("review_savings") && /(?:высвободите|снимите|возьмите из|используйте накопления)/iu.test(text)) return;
  if (!facts.savings_total && !facts.planned_savings && /(?:ваши накопления|из кармана|ваши сбережения)/iu.test(text)) return;
  return text;
}

const priorities = {
  check_later: "Дождитесь поступления денег. Тогда не придётся искать скидку, уменьшать накопления или менять планы.",
  lower_price: "Сначала поищите более дешёвый вариант. Так можно сохранить внесённые планы.",
  review_savings: "Если покупку нельзя отложить, оцените, готовы ли вы отдалить цель накопления.",
  move_savings_plan: "Если срок накопления гибкий, можно пересмотреть разовый взнос, сохранив уже отложенные средства.",
  buy_as_planned: "Покупка укладывается в известный бюджет. Перед оплатой оставьте деньги на ещё не внесённые расходы.",
  review_limits: "Сначала сравните оставшиеся деньги с обычными тратами до конца месяца.",
  review_plans: "Пока лучше отложить решение о покупке.",
  recheck: "Проверьте другую цену или дату.",
};

function checkedPart(raw: unknown, min: number, max: number, consultation: Consultation, option: string) {
  const full = prose(raw, min, max, consultation, option);
  if (full || typeof raw !== "string" || raw.length > max || /[<>@{}\[\]a-z]|кредит|точно поступ/iu.test(raw)) {
    return { text: full, complete: !!full };
  }
  // Keep a complete opening sentence when an unrelated follow-up makes an unsupported claim.
  // Never splice the end of a sentence or keep a fragment after a rejected instruction.
  const first = raw.match(/^([^.!?]+[.!?])\s+/u)?.[1];
  if (first && /\p{N}/u.test(raw.slice(first.length))) return { text: undefined, complete: false };
  return { text: prose(first, min, max, consultation, option), complete: false };
}

export function composeAdvice(consultation: Consultation, raw?: unknown): {
  advice: AdviceText; source?: "mixed" | "calculation";
} {
  const { scenarios, reason, input } = consultation;
  const valid = record(raw) && Object.keys(raw).length === 3 && Object.hasOwn(raw, "recommendation") && record(raw.comparisons)
    && Object.keys(raw.comparisons).every((key) => scenarios.some(({ code }) => code === key))
    && scenarios.some(({ code }) => code === raw.preferred);
  const comparisons = valid && record(raw.comparisons) ? raw.comparisons : {};
  const choice = valid ? scenarios.find((item) => item.code === raw.preferred)!.code : scenarios[0].code;
  const headline = checkedPart(valid ? raw.recommendation : undefined, 30, 400, consultation, choice);
  const parts = new Map(scenarios.map(({ code }) => [code, checkedPart(comparisons[code], 20, 220, consultation, code)]));
  const preferred = headline.text || parts.get(choice)?.text ? choice : scenarios[0].code;
  const ordered = [...scenarios].sort((a, b) => Number(b.code === preferred) - Number(a.code === preferred));
  const lead = ordered[0].code === "check_later" && !input.facts.until_income
    ? "Перенесите покупку на день, когда по прогнозу останется запас на расходы."
    : priorities[ordered[0].code];
  const seen = new Set([headline.text]);
  let accepted = headline.text ? 1 : 0;
  let complete = headline.complete;
  const options = ordered.map(({ code, ...option }) => {
    const part = parts.get(code);
    if (!part?.complete) complete = false;
    const explanation = part?.text;
    if (!explanation || seen.has(explanation)) return option;
    seen.add(explanation);
    accepted++;
    return { ...option, explanation };
  });
  const explanation = [headline.text ?? lead, reason].filter(Boolean).join(" ");
  const advice = { explanation, options };
  return complete && accepted === ordered.length + 1 ? { advice } : { advice, source: accepted ? "mixed" : "calculation" };
}
