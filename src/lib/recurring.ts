import { endOfMonth, format, parseISO } from 'date-fns';
import type { Expense } from './api';

const keyOf = (expense: Expense): string =>
  [expense.category, expense.cabin_number ?? '', expense.description].map((part) => String(part).trim().toLowerCase()).join('|');

const monthOf = (iso: string): string => iso.slice(0, 7);

/**
 * Gastos mensuales que todavía no se cargaron este mes: el último de cada uno (misma categoría, cabaña y
 * descripción). Si el último ya no está marcado como mensual, dejó de repetirse.
 */
export function pendingRecurring(expenses: Expense[], today: string): Expense[] {
  const latest = new Map<string, Expense>();
  for (const expense of expenses) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(expense.expense_date)) continue;
    const key = keyOf(expense);
    const previous = latest.get(key);
    const newer =
      !previous ||
      expense.expense_date > previous.expense_date ||
      (expense.expense_date === previous.expense_date && expense.created_at > previous.created_at);
    if (newer) latest.set(key, expense);
  }
  return [...latest.values()]
    .filter((expense) => expense.recurring && monthOf(expense.expense_date) < monthOf(today))
    .sort((a, b) => a.expense_date.slice(8).localeCompare(b.expense_date.slice(8)) || a.category.localeCompare(b.category));
}

/** El mismo día en el mes de hoy (31 → último día del mes), sin pasarse de hoy */
export function dateThisMonth(expense: Expense, today: string): string {
  const lastDay = format(endOfMonth(parseISO(`${monthOf(today)}-01`)), 'yyyy-MM-dd');
  const date = `${monthOf(today)}-${expense.expense_date.slice(8, 10)}`;
  return [date, lastDay, today].sort()[0];
}
