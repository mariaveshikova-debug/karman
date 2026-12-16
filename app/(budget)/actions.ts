"use server";

import { revalidatePath } from "next/cache";
import { isBudgetDate, todayInMoscow } from "@/lib/budget";
import { readRublesToKopecks } from "@/lib/money";
import type { BudgetCommand } from "@/lib/supabase/budget-repository";
import { getSupabaseConfig, isBudgetPlanningEnabled } from "@/lib/supabase/config";
import { requireBudgetRepository } from "@/lib/supabase/server";

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const saveError = "Не удалось сохранить изменения. Повторите попытку.";
const paths = ["/", "/accounts", "/pockets", "/plans", "/plans/income", "/plans/budgets", "/history", "/expenses/new", "/purchase-check"];

export async function saveBudgetChange(
  command: BudgetCommand, _previous: { error?: string; success?: boolean }, form: FormData,
): Promise<{ error?: string; success?: boolean }> {
  if (!isBudgetPlanningEnabled() || !getSupabaseConfig()) return { error: saveError };
  const repository = await requireBudgetRepository();
  if ("id" in command ? !uuid.test(command.id) : !uuid.test(command.requestId)) return { error: "Запись недоступна." };
  if (command.kind === "plan" && command.planId && !uuid.test(command.planId)) return { error: "Запись недоступна." };
  if (command.kind === "pocket" && command.pocketId && !uuid.test(command.pocketId)) return { error: "Запись недоступна." };
  if (command.kind === "limit" && command.limitId && !uuid.test(command.limitId)) return { error: "Запись недоступна." };
  if (command.kind === "expense-schedule" && !uuid.test(command.scheduleId)) return { error: "Запись недоступна." };

  function value(name: string) {
    const field = form.get(name);
    return typeof field === "string" ? field.trim() : "";
  }

  try {
    let error: string | null;
    if (command.kind === "plan-status") {
      const change = value("change");
      if (change !== "complete" && change !== "undo" && change !== "cancel") return { error: saveError };
      const account = value("account");
      const category = value("category");
      if ((account && !uuid.test(account)) || (category && !uuid.test(category))) return { error: saveError };
      const actual = form.has("actual") ? readRublesToKopecks(value("actual")) : null;
      if (form.has("actual") && !actual) return { error: "Введите фактическую сумму поступления больше нуля." };
      error = await repository.changePlan(command.id, change, account || null, category || null, actual);
    } else if (command.kind === "adjust") {
      const amount = readRublesToKopecks(value("amount"));
      const direction = value("direction");
      const request = value("request");
      if (!amount) return { error: "Введите корректную сумму больше нуля." };
      if (!uuid.test(request) || (direction !== "release" && direction !== "reserve")) return { error: saveError };
      const account = value("account");
      if (!uuid.test(account)) return { error: "Выберите счёт." };
      error = await repository.adjustPocket(command.id, account, direction === "release" ? -amount : amount, request);
    } else if (command.kind === "limit") {
      const remove = value("remove") === "yes";
      const category = value("category");
      const amount = readRublesToKopecks(value("amount"));
      if (remove && !command.limitId) return { error: saveError };
      if (!remove && !uuid.test(category)) return { error: "Выберите категорию." };
      if (!remove && !amount) return { error: "Введите сумму больше нуля." };
      error = await repository.saveLimit(command.requestId, command.limitId, remove ? null : category, remove ? null : amount);
    } else if (command.kind === "income-schedule") {
      const remove = value("remove") === "yes";
      const title = value("title");
      const amount = readRublesToKopecks(value("amount"));
      const date = value("date");
      const secondValue = value("second");
      const second = secondValue ? Number(secondValue) : null;
      if (!remove && (!title || title.length > 80)) return { error: "Укажите короткое название." };
      if (!remove && !amount) return { error: "Введите сумму больше нуля." };
      if (!remove && !isBudgetDate(date)) return { error: "Выберите дату первого поступления." };
      if (!remove && second !== null && (!Number.isInteger(second) || second < 1 || second > 31 || second === Number(date.slice(-2)))) {
        return { error: "Укажите другой день месяца от 1 до 31." };
      }
      error = await repository.saveIncome(command.requestId, title, remove ? null : amount, remove ? null : date, remove ? null : second);
    } else if (command.kind === "expense-schedule") {
      const remove = value("remove") === "yes";
      const title = value("title");
      const amount = readRublesToKopecks(value("amount"));
      const date = value("date");
      if (!remove && (!title || title.length > 80 || !amount || !isBudgetDate(date))) {
        return { error: "Укажите название, сумму и дату первого платежа." };
      }
      error = await repository.saveRecurringExpense(command.requestId, command.scheduleId, null,
        remove ? null : title, remove ? null : amount, remove ? null : date);
    } else {
      const title = value("title");
      const amount = readRublesToKopecks(value("amount"));
      if (!title || title.length > 80) return { error: title ? "Сократите название." : "Укажите название." };
      if (amount === null || (command.kind !== "account" && amount === 0)) {
        return { error: command.kind === "account" ? "Введите корректную сумму или ноль." : "Введите корректную сумму больше нуля." };
      }
      if (command.kind === "account") {
        error = await repository.createAccount(command.requestId, title, amount);
      } else if (command.kind === "pocket") {
        const account = value("account");
        if (!uuid.test(account)) return { error: "Выберите счёт." };
        const enabled = value("hasSchedule") === "on";
        const scheduleAmount = readRublesToKopecks(value("scheduleAmount"));
        const date = value("scheduleDate");
        const cadence = value("cadence");
        if (enabled && (!scheduleAmount || !isBudgetDate(date) || (cadence !== "weekly" && cadence !== "monthly"))) {
          return { error: "Укажите сумму, дату и периодичность пополнения." };
        }
        const schedule = enabled && scheduleAmount && (cadence === "weekly" || cadence === "monthly")
          ? { amount: scheduleAmount, date, cadence } as const : null;
        error = await repository.savePocket(command.requestId, account, title, amount, command.pocketId, schedule);
      } else if (command.kind === "plan") {
        const kind = value("kind");
        if (kind !== "expense" && kind !== "income" && kind !== "savings") return { error: "Выберите тип плана." };
        const date = value("date");
        if (!isBudgetDate(date) || date < todayInMoscow()) return { error: "Укажите дату не раньше сегодня." };
        const pocket = kind === "savings" ? value("pocket") : null;
        if (kind === "savings" && (!pocket || !uuid.test(pocket))) return { error: "Выберите карман." };
        error = kind === "expense" && value("repeatMonthly") === "on"
          ? await repository.saveRecurringExpense(command.requestId, null, command.planId ?? null, title, amount, date)
          : await repository.savePlan({
          requestId: command.requestId, planId: command.planId, title, amount, kind, date, pocket,
        });
      } else {
        return { error: saveError };
      }
    }
    if (error) return { error };
  } catch {
    return { error: saveError };
  }

  for (const path of paths) revalidatePath(path);
  revalidatePath("/pockets/[id]", "page");
  return { success: true };
}

export async function deleteBudgetLimit(id: string, requestId: string) {
  const form = new FormData();
  form.set("remove", "yes");
  return (await saveBudgetChange({ kind: "limit", requestId, limitId: id }, {}, form)).error;
}
