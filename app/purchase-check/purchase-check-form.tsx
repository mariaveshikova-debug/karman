"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { PocketIcon } from "@/components/pocket-icon";
import { PocketShell } from "@/components/pocket-shell";
import { Button } from "@/components/ui/button";
import { formatRubles } from "@/lib/my-pocket";
import { displayBudgetDate } from "@/lib/budget";
import type { PurchaseResult } from "@/lib/purchase-check";
import type { AdviceSubject } from "@/lib/karman-advice";
import { checkPurchase, getPurchaseAdvice } from "./actions";
import { AdviceStatus } from "./advice-status";
import formStyles from "../expenses/new/expense-form.module.css";
import styles from "./purchase-check.module.css";

export function PurchaseCheckForm({ availableKopecks, today, adviceEnabled }: {
  availableKopecks: number; today?: string; adviceEnabled?: boolean;
}) {
  const [state, action, pending] = useActionState(checkPurchase, { kind: "initial" });
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [timing, setTiming] = useState("now");
  const [date, setDate] = useState(today ?? "");
  const [editingBlocked, setEditingBlocked] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);
  const amountField = useRef<HTMLInputElement>(null);
  const dateField = useRef<HTMLInputElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const errors = state.kind === "invalid" ? state.errors : {};

  useEffect(() => {
    if (state.kind === "result") {
      resultHeading.current?.focus();
    } else if (state.kind === "invalid") {
      (state.errors.title ? titleField : state.errors.amount ? amountField : dateField).current?.focus();
    }
  }, [state]);

  if (adviceEnabled && !editingBlocked && !pending && (state.kind === "result" || state.kind === "forecast-blocked")) {
    return (
      <PurchaseAnswer key={JSON.stringify(state)} initial={state} fields={{ title, amount, timing, date }}
        headingRef={resultHeading} onEditBlocked={() => setEditingBlocked(true)} />
    );
  }
  if (state.kind === "result" && !editingBlocked && !pending) {
    return (
      <PocketShell title="Результат проверки" backHref="/purchase-check" budgetPlanning={Boolean(today)}>
        <PurchaseOutcome result={state.result} headingRef={resultHeading} />
      </PocketShell>
    );
  }

  return (
    <PocketShell title="По карману ли покупка?" backHref="/" budgetPlanning={Boolean(today)}>
      <section className="pocket-panel pocket-available" aria-labelledby="purchase-available">
        <h2 className="pocket-metric-label" id="purchase-available">Можно потратить сейчас</h2>
        <p className="pocket-amount">{formatRubles(availableKopecks / 100)}</p>
      </section>

      <form className={formStyles.form} action={action} aria-busy={pending} onSubmit={() => setEditingBlocked(false)}>
        <div className={formStyles.field}>
          <label htmlFor="purchase-title">Что хотите купить?</label>
          <input
            ref={titleField} id="purchase-title" name="title" value={title}
            onChange={(event) => setTitle(event.target.value)} placeholder="Например, наушники"
            readOnly={pending} aria-required="true" aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "purchase-title-error" : undefined}
          />
          {errors.title && <p className={formStyles.fieldError} id="purchase-title-error">{errors.title}</p>}
        </div>
        <div className={formStyles.field}>
          <label htmlFor="purchase-amount">Стоимость</label>
          <div className={formStyles.amount}>
            <input
              ref={amountField} id="purchase-amount" name="amount" inputMode="decimal" value={amount}
              onChange={(event) => setAmount(event.target.value)} placeholder="0"
              readOnly={pending} aria-required="true" aria-invalid={Boolean(errors.amount)}
              aria-describedby={errors.amount ? "purchase-amount-error" : undefined}
            />
            <span aria-hidden="true">₽</span>
          </div>
          {errors.amount && <p className={formStyles.fieldError} id="purchase-amount-error">{errors.amount}</p>}
        </div>
        {today ? (
          <>
            <div className={formStyles.field}>
              <label htmlFor="purchase-timing">Когда?</label>
              <select id="purchase-timing" name="timing" value={timing} disabled={pending} onChange={(event) => setTiming(event.target.value)}>
                <option value="now">Сейчас</option>
                <option value="date">К выбранной дате</option>
              </select>
            </div>
            {timing === "date" && (
              <div className={formStyles.field}>
                <label htmlFor="purchase-date">Дата покупки</label>
                <input id="purchase-date" ref={dateField} name="date" type="date" min={today} value={date} readOnly={pending}
                  aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? "purchase-date-error" : undefined}
                  onChange={(event) => setDate(event.target.value)} />
                {errors.date && <p id="purchase-date-error" className={formStyles.fieldError}>{errors.date}</p>}
              </div>
            )}
          </>
        ) : (
          <dl className={styles.timing}><dt>Когда?</dt><dd><PocketIcon name="clock" /> Сейчас</dd></dl>
        )}
        <p className="pocket-description">
          {today && timing === "date"
            ? "Рассчитаем доступную сумму к концу выбранного дня по внесённым планам."
            : today ? "Проверим свободную сумму и влияние покупки на предстоящие планы."
              : "Сравним стоимость покупки с текущей свободной суммой."}
        </p>
        {state.kind === "error" && (
          <p role="alert" className={formStyles.submitError}>Не удалось проверить покупку. Повторите попытку.</p>
        )}
        {state.kind === "empty" && (
          <p role="alert" className={formStyles.submitError}>В бюджете больше нет счетов. Проверка пока недоступна.</p>
        )}
        {state.kind === "forecast-blocked" && (
          <BlockedForecast subject={state} />
        )}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Проверяем покупку…" : state.kind === "error" ? "Повторить" : "Проверить покупку"}
        </Button>
      </form>
      {pending && <p className="sr-only" role="status">Проверяем покупку…</p>}
    </PocketShell>
  );
}

function BlockedForecast({ subject }: { subject: Extract<AdviceSubject, { kind: "forecast-blocked" }> }) {
  return (
    <div role="alert" className={formStyles.submitError}>
      <p>Не удалось оценить покупку к этой дате.</p>
      <p>{subject.issue.kind === "overdue" ? "Уточните даты или отметьте выполненными просроченные планы."
        : subject.issue.kind === "account-deficit"
          ? `По планам на счёте «${subject.issue.account}» возникнет нехватка ${displayBudgetDate(subject.issue.date)}.`
          : `По планам возникнет нехватка ${displayBudgetDate(subject.issue.date)}.`}</p>
      <Link href="/plans" className="underline">Открыть планы</Link>
    </div>
  );
}

function PurchaseAnswer({ initial, fields, headingRef, onEditBlocked }: {
  initial: AdviceSubject;
  fields: Record<"title" | "amount" | "timing" | "date", string>;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onEditBlocked: () => void;
}) {
  const [state, requestAdvice, pending] = useActionState(getPurchaseAdvice.bind(null, JSON.stringify(initial)), { kind: "initial" });
  const checked = state.kind === "initial" ? initial : state.checked ?? initial;
  const retry = state.kind === "error" || state.kind === "timeout";
  return (
    <PocketShell title="Результат проверки" backHref="/purchase-check" budgetPlanning>
      {state.kind !== "initial" && state.updated && <p role="status" className="pocket-description">Бюджет обновился. Показан актуальный результат.</p>}
      {checked.kind === "result" ? <PurchaseOutcome result={checked.result} headingRef={headingRef} />
        : <><BlockedForecast subject={checked} /><Button type="button" variant="secondary" onClick={onEditBlocked}>Вернуться к форме</Button></>}
      <section className="pocket-panel grid gap-ui-12 p-ui-16" aria-labelledby="advice-heading" aria-busy={pending}>
        <h2 className="text-pocket-heading font-bold" id="advice-heading">Совет Кармана</h2>
        {pending ? <AdviceStatus kind="loading" />
          : retry ? <AdviceStatus kind={state.kind} /> : null}
        {!pending && state.kind === "success" && state.advice && (
          <div className="grid gap-ui-8" role="status">
            {state.source && <p className="pocket-description">
              {state.source === "legacy" ? "Gemma выбрала варианты. Суммы и пояснения рассчитаны Карманом."
                : state.source === "mixed" ? "Совет Gemma дополнен проверенным расчётом Кармана."
                  : "Варианты рассчитаны Карманом. Пояснение Gemma сейчас недоступно."}
            </p>}
            <p>{state.advice.explanation}</p>
            <ul className="grid gap-ui-8">
              {state.advice.options.map(({ href, text, explanation }) => (
                <li className="grid gap-ui-4" key={text}>
                  <Link href={href} className="text-primary-ink underline">{text}</Link>
                  {explanation && <p className="pocket-description">{explanation}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {(state.kind !== "success" || state.source) && (
          <form action={requestAdvice}>
            {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
            <Button className="w-full" variant="secondary" type="submit" disabled={pending}>
              {retry || (state.kind === "success" && state.source) ? "Повторить запрос совета" : "Получить совет"}
            </Button>
          </form>
        )}
      </section>
    </PocketShell>
  );
}

function PurchaseOutcome({
  result, headingRef,
}: { result: PurchaseResult; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const affordable = result.kind === "affordable";
  const shortfall = result.kind === "shortfall";
  const date = result.planning?.date;
  const risk = result.planning?.risk;
  const limitRisk = result.planning?.limitRisk;
  return (
    <>
      <section className={styles.outcome} aria-labelledby="purchase-result">
        <span className={styles.badge} data-kind={result.kind}>
          <PocketIcon name={affordable ? "check" : "info"} />
        </span>
        <h2 ref={headingRef} id="purchase-result" tabIndex={-1}>
          {affordable ? "Покупка по карману" : shortfall ? `Не хватает ${formatRubles(result.differenceKopecks / 100)}`
            : result.planning?.incomplete || result.planning?.coverageEnd ? "Денег хватает по известным данным, но прогноз неполный"
              : date ? "К выбранной дате хватает, но есть риск" : "Сейчас хватает, но есть риск"}
        </h2>
        <p className="pocket-description">{result.title}</p>
      </section>

      <dl className={`pocket-panel ${styles.summary}`} data-kind={result.kind}>
        <div><dt>Стоимость покупки</dt><dd>{formatRubles(result.costKopecks / 100)}</dd></div>
        <div><dt>{date ? `Доступно к ${displayBudgetDate(date)}` : "Доступно сейчас"}</dt><dd>{formatRubles(result.availableKopecks / 100)}</dd></div>
        <div>
          <dt>{shortfall ? "Не хватает" : "Останется после покупки"}</dt>
          <dd>{formatRubles(result.differenceKopecks / 100)}</dd>
        </div>
      </dl>
      {result.planning && (
        <div className="grid gap-ui-4">
          {date && <p className="pocket-description">Свободно сейчас: {formatRubles(result.planning.current / 100)}.</p>}
          {result.planning.incomplete && <p className="pocket-description">Влияние на будущий бюджет пока неясно. Уточните просроченные планы.</p>}
          {result.planning.coverageEnd && <p className="pocket-description">
            Как минимум один график учтён только до {displayBudgetDate(result.planning.coverageEnd)}. На выбранную дату часть регулярных событий пока неизвестна.
          </p>}
          {risk && "date" in risk && <p className="pocket-description">
            {risk.issue?.kind === "account-deficit"
              ? `К ${displayBudgetDate(risk.date)} ожидается нехватка на счёте «${risk.issue.account}».`
              : `К ${displayBudgetDate(risk.date)} на внесённые планы может не хватить ${formatRubles(risk.shortfall / 100)}.`}
          </p>}
          {limitRisk && <p className="pocket-description">
            После покупки свободных денег меньше, чем оставшийся запас по месячным лимитам ({formatRubles(limitRisk.limitHeadroom / 100)}).
            Лимиты показывают запас на возможные расходы.
          </p>}
          {result.planning.earliestDate && !affordable ? <p className="pocket-description">
            {shortfall ? `По текущим планам сумма будет доступна к ${displayBudgetDate(result.planning.earliestDate)}.`
              : `По текущим планам стоит проверить перенос покупки на ${displayBudgetDate(result.planning.earliestDate)}.`}
          </p> : shortfall && <p className="pocket-description">По внесённым данным пока нельзя назвать дату, к которой денег будет достаточно.</p>}
          {(date || risk) && <p className="pocket-description">{result.planning.hasProjectionData || risk
            ? "Прогноз зависит от исполнения планов и ожидаемых поступлений."
            : "Будущих событий в расчёте пока нет. Прогноз опирается на текущий бюджет."}</p>}
        </div>
      )}
      <p className="pocket-description">Проверка не меняет бюджет и не записывает расход.</p>
      <div className={styles.actions}>
        {affordable && <Button asChild size="lg"><Link href="/">Понятно</Link></Button>}
        <Button asChild size="lg" variant={affordable ? "secondary" : "default"}>
          <a href="/purchase-check">Проверить другую покупку</a>
        </Button>
      </div>
    </>
  );
}
