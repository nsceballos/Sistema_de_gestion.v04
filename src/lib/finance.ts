import {
  addMonths, differenceInCalendarDays, differenceInCalendarMonths, eachDayOfInterval, endOfMonth, format, isLastDayOfMonth,
  isValid, parseISO, startOfMonth, subDays, subMonths, subYears,
} from 'date-fns';
import { es } from 'date-fns/locale';
import type { Commission, Expense, Guest, ReservationSource } from './api';
import { isActive } from './reservations.ts';

// Cálculos del resumen financiero. Todo trabaja con fechas YYYY-MM-DD (se comparan como texto) para
// evitar corrimientos por zona horaria. Los ingresos se asignan a la fecha de entrada de la reserva.

export type Currency = 'USD' | 'ARS';

/** Rango de fechas con los dos extremos incluidos */
export interface DateRange {
  start: string;
  end: string;
}

export type PeriodKind = 'month' | 'year' | 'last12' | 'custom';

/** Lo elegido en los controles. Se guardan todos los campos para no perderlos al cambiar de tipo */
export interface PeriodSelection {
  kind: PeriodKind;
  /** YYYY-MM */
  month: string;
  year: number;
  from: string;
  to: string;
}

/** year: mismo período del año anterior · previous: el período inmediatamente anterior · other: elegido a mano */
export type CompareMode = 'year' | 'previous' | 'other' | 'none';

const MAX_CUSTOM_DAYS = 366 * 10;

const iso = (date: Date): string => format(date, 'yyyy-MM-dd');
const day = (value: string): string => value.slice(0, 10);
const inRange = (value: string, range: DateRange): boolean => day(value) >= range.start && day(value) <= range.end;

const monthRange = (date: Date): DateRange => ({ start: iso(startOfMonth(date)), end: iso(endOfMonth(date)) });

// ── Períodos ───────────────────────────────────────────────────────────────

/** Fechas del período elegido; null si el rango personalizado está incompleto o no tiene sentido */
export function resolvePeriod(selection: PeriodSelection, today: string): DateRange | null {
  switch (selection.kind) {
    case 'month':
      return monthRange(parseISO(`${selection.month}-01`));
    case 'year':
      return { start: `${selection.year}-01-01`, end: `${selection.year}-12-31` };
    case 'last12': {
      const now = parseISO(today);
      return { start: iso(startOfMonth(subMonths(now, 11))), end: iso(endOfMonth(now)) };
    }
    case 'custom': {
      const { from, to } = selection;
      // Mientras se escribe el año, el navegador informa valores como 0002-01-01
      if (from < '2000' || to >= '2100' || from > to) return null;
      const start = parseISO(from);
      const end = parseISO(to);
      if (!isValid(start) || !isValid(end) || differenceInCalendarDays(end, start) > MAX_CUSTOM_DAYS) return null;
      return { start: from, end: to };
    }
  }
}

/** true si el rango son meses completos (del día 1 al último día de un mes) */
function isWholeMonths(range: DateRange): boolean {
  return range.start.endsWith('-01') && isLastDayOfMonth(parseISO(range.end));
}

/** El mismo período, un año antes (febrero completo sigue siendo febrero completo en años bisiestos) */
export function yearBefore(range: DateRange): DateRange {
  const end = subYears(parseISO(range.end), 1);
  return {
    start: iso(subYears(parseISO(range.start), 1)),
    end: iso(isWholeMonths(range) ? endOfMonth(end) : end),
  };
}

/** El período de igual duración inmediatamente anterior: la misma cantidad de meses, o de días */
export function periodBefore(range: DateRange): DateRange {
  const start = parseISO(range.start);
  const end = parseISO(range.end);
  if (isWholeMonths(range)) {
    const months = differenceInCalendarMonths(end, start) + 1;
    return { start: iso(subMonths(start, months)), end: iso(subDays(start, 1)) };
  }
  const days = differenceInCalendarDays(end, start) + 1;
  return { start: iso(subDays(start, days)), end: iso(subDays(start, 1)) };
}

/** Comparaciones que tienen sentido para cada tipo de período */
export function compareModesFor(kind: PeriodKind): CompareMode[] {
  if (kind === 'year') return ['year', 'other', 'none'];
  if (kind === 'last12') return ['year', 'none'];
  return ['year', 'previous', 'other', 'none'];
}

export function resolveComparison(
  range: DateRange,
  mode: CompareMode,
  other: PeriodSelection,
  today: string,
): DateRange | null {
  if (mode === 'none') return null;
  if (mode === 'year') return yearBefore(range);
  if (mode === 'previous') return periodBefore(range);
  return resolvePeriod(other, today);
}

/** "diciembre 2026", "2026", "ene 2026 – mar 2026" o "1/12/2026 – 15/12/2026" */
export function rangeLabel(range: DateRange): string {
  const start = parseISO(range.start);
  const end = parseISO(range.end);
  if (isWholeMonths(range)) {
    if (range.start.slice(0, 7) === range.end.slice(0, 7)) return format(start, 'MMMM yyyy', { locale: es });
    if (range.start.slice(0, 4) === range.end.slice(0, 4) && differenceInCalendarMonths(end, start) === 11) {
      return format(start, 'yyyy');
    }
    return `${format(start, 'MMM yyyy', { locale: es })} – ${format(end, 'MMM yyyy', { locale: es })}`;
  }
  return `${format(start, 'd/M/yyyy')} – ${format(end, 'd/M/yyyy')}`;
}

/** Los meses que toca el rango, recortados a él */
export function monthsOf(range: DateRange): DateRange[] {
  const first = startOfMonth(parseISO(range.start));
  const count = differenceInCalendarMonths(parseISO(range.end), first) + 1;
  return Array.from({ length: count }, (_, i) => {
    const month = monthRange(addMonths(first, i));
    return {
      start: month.start > range.start ? month.start : range.start,
      end: month.end < range.end ? month.end : range.end,
    };
  });
}

/** Los `count` meses completos que terminan en el mes de `range` */
export function monthsUntil(range: DateRange, count: number): DateRange[] {
  const last = parseISO(range.start);
  return Array.from({ length: count }, (_, i) => monthRange(subMonths(last, count - 1 - i)));
}

// ── Totales ────────────────────────────────────────────────────────────────

/**
 * Noches ocupadas de una cabaña dentro del rango. Cada reserva ocupa las noches [entrada, salida): la
 * noche de la salida no cuenta. Las noches se marcan por fecha, así que las reservas superpuestas no
 * se cuentan dos veces.
 */
export function occupiedNights(
  guests: (Pick<Guest, 'cabin_number' | 'check_in_date' | 'check_out_date'> & Partial<Pick<Guest, 'cancelled_at'>>)[],
  cabin: number,
  range: DateRange,
): number {
  const occupied = new Set<string>();
  for (const guest of guests) {
    if (guest.cabin_number !== cabin || !isActive(guest)) continue;
    const checkIn = parseISO(day(guest.check_in_date));
    const checkOut = parseISO(day(guest.check_out_date));
    if (!isValid(checkIn) || !isValid(checkOut)) continue;
    const first = day(guest.check_in_date) > range.start ? checkIn : parseISO(range.start);
    const lastNight = subDays(checkOut, 1);
    const last = iso(lastNight) < range.end ? lastNight : parseISO(range.end);
    if (last < first) continue;
    for (const night of eachDayOfInterval({ start: first, end: last })) occupied.add(iso(night));
  }
  return occupied.size;
}

/** En los demás canales el monto cargado ya es el final */
export const chargesCommission = (source: ReservationSource): boolean => source === 'Booking';

/** Lo que cobra el canal por una reserva, en %: el propio de la reserva o, si no tiene, el del canal */
export function commissionPercent(
  guest: { source: ReservationSource; commission_percent?: number | null },
  commissions: Commission[],
): number {
  if (!chargesCommission(guest.source)) return 0;
  return guest.commission_percent ?? commissions.find(({ id }) => id === guest.source)?.percent ?? 0;
}

/** Lo que ingresa por una reserva: el total o, si se canceló, lo que no se devolvió */
export function incomeOf(guest: Guest, currency: Currency): number {
  if (isActive(guest)) return currency === 'USD' ? guest.total_amount_usd : guest.total_amount_ars;
  if (currency === 'ARS') return guest.retained_ars;
  return guest.total_amount_ars > 0 ? (guest.retained_ars * guest.total_amount_usd) / guest.total_amount_ars : 0;
}

export const SHARED_EXPENSES = 'Las dos cabañas';

export interface FinancialSummary {
  income: number;
  /** Parte de los ingresos que todavía no está registrada como cobrada */
  pending: number;
  /** Gastos cargados más comisiones */
  expenses: number;
  /** Comisiones de los canales, ya incluidas en `expenses` */
  commissions: number;
  profit: number;
  /** Reservas vigentes con entrada en el período */
  reservations: number;
  /** De esas, las que todavía no empezaron */
  upcoming: number;
  /** Ingreso promedio por noche de esas reservas; null si no hay noches */
  averageRate: number | null;
  occupiedNights: number;
  availableNights: number;
  /** % de noches ocupadas sobre las disponibles */
  occupancy: number;
  incomeByCabin: Map<string, number>;
  incomeBySource: Map<string, number>;
  expensesByCategory: Map<string, number>;
  expensesByCabin: Map<string, number>;
  /** Ingresos menos comisiones, gastos propios y la parte que le toca de los compartidos */
  profitByCabin: Map<string, number>;
  /** Hay gastos asignados a una cabaña: sin eso, separar por cabaña no dice nada */
  hasCabinExpenses: boolean;
  /** false si no hay ninguna reserva ni gasto cargado en el período */
  hasData: boolean;
}

const add = (map: Map<string, number>, key: string, amount: number) => map.set(key, (map.get(key) ?? 0) + amount);

export function summarize(
  guests: Guest[],
  expenses: Expense[],
  range: DateRange,
  currency: Currency,
  cabins: readonly number[],
  today: string,
  commissions: Commission[] = [],
): FinancialSummary {
  const incomeByCabin = new Map<string, number>();
  const incomeBySource = new Map<string, number>();
  const expensesByCategory = new Map<string, number>();
  const expensesByCabin = new Map<string, number>();
  const profitByCabin = new Map<string, number>(cabins.map((cabin) => [`Cabaña ${cabin}`, 0]));

  const inPeriod = guests.filter((guest) => inRange(guest.check_in_date, range));
  const stays = inPeriod.filter(isActive);
  let income = 0;
  let pending = 0;
  let totalCommissions = 0;
  /** Sin lo retenido de canceladas, que no tiene noches */
  let stayIncome = 0;
  let stayNights = 0;
  for (const guest of inPeriod) {
    const amount = incomeOf(guest, currency);
    if (!isActive(guest) && amount === 0) continue;
    income += amount;
    add(profitByCabin, `Cabaña ${guest.cabin_number}`, amount);
    if (isActive(guest)) {
      stayIncome += amount;
      stayNights += guest.num_nights;
      pending += Math.max(0, (currency === 'USD' ? guest.balance_usd : guest.balance_ars) || 0);
      const commission = (amount * commissionPercent(guest, commissions)) / 100;
      if (commission > 0) {
        totalCommissions += commission;
        add(expensesByCategory, `Comisión ${guest.source}`, commission);
        add(profitByCabin, `Cabaña ${guest.cabin_number}`, -commission);
      }
    }
    add(incomeByCabin, `Cabaña ${guest.cabin_number}`, amount);
    add(incomeBySource, guest.source || 'Sin especificar', amount);
  }

  const spent = expenses.filter((expense) => inRange(expense.expense_date, range));
  let totalExpenses = totalCommissions;
  for (const expense of spent) {
    const amount = currency === 'USD' ? expense.amount_usd : expense.amount_ars;
    totalExpenses += amount;
    add(expensesByCategory, expense.category.trim() || 'Sin categoría', amount);
    add(expensesByCabin, expense.cabin_number ? `Cabaña ${expense.cabin_number}` : SHARED_EXPENSES, amount);
    if (expense.cabin_number) add(profitByCabin, `Cabaña ${expense.cabin_number}`, -amount);
    else for (const cabin of cabins) add(profitByCabin, `Cabaña ${cabin}`, -amount / cabins.length);
  }

  const nights = cabins.reduce((sum, cabin) => sum + occupiedNights(guests, cabin, range), 0);
  const available = (differenceInCalendarDays(parseISO(range.end), parseISO(range.start)) + 1) * cabins.length;

  return {
    income,
    pending,
    expenses: totalExpenses,
    commissions: totalCommissions,
    profit: income - totalExpenses,
    reservations: stays.length,
    upcoming: stays.filter((guest) => day(guest.check_in_date) > today).length,
    averageRate: stayNights > 0 ? stayIncome / stayNights : null,
    occupiedNights: nights,
    availableNights: available,
    occupancy: available > 0 ? (nights / available) * 100 : 0,
    incomeByCabin,
    incomeBySource,
    expensesByCategory,
    expensesByCabin,
    profitByCabin,
    hasCabinExpenses: spent.some((expense) => Boolean(expense.cabin_number)),
    hasData: stays.length > 0 || income > 0 || spent.length > 0,
  };
}

export interface Change {
  diff: number;
  /** Variación %; null si la base es 0 o negativa (el porcentaje no significaría nada) */
  percent: number | null;
}

export function changeBetween(current: number, base: number): Change {
  const diff = current - base;
  return { diff, percent: base > 0 ? (diff / base) * 100 : null };
}

/** Une los conceptos de los dos períodos, del mayor al menor */
export function breakdownRows(
  current: Map<string, number>,
  base: Map<string, number> | null,
): { name: string; current: number; base: number }[] {
  return [...new Set([...current.keys(), ...(base?.keys() ?? [])])]
    .map((name) => ({ name, current: current.get(name) ?? 0, base: base?.get(name) ?? 0 }))
    .sort((a, b) => b.current - a.current || b.base - a.base || a.name.localeCompare(b.name));
}
