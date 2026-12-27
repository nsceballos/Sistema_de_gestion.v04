import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  breakdownRows, changeBetween, monthsOf, monthsUntil, occupiedNights, periodBefore, rangeLabel, resolveComparison,
  resolvePeriod, summarize, yearBefore,
} from '../src/lib/finance.ts';

const TODAY = '2026-12-27';
const range = (start, end) => ({ start, end });
const pick = (kind, extra = {}) => ({ kind, month: '2026-12', year: 2026, from: '', to: '', ...extra });
const guest = (check_in_date, check_out_date, num_nights, usd, extra = {}) => ({
  id: check_in_date, cabin_number: 1, source: 'Booking', check_in_date, check_out_date, num_nights,
  total_amount_usd: usd, total_amount_ars: usd * 1000, ...extra,
});
const expense = (expense_date, usd, category = 'Limpieza') => ({ expense_date, category, amount_usd: usd, amount_ars: usd * 1000 });

describe('períodos', () => {
  test('mes, año y últimos 12 meses', () => {
    assert.deepEqual(resolvePeriod(pick('month'), TODAY), range('2026-12-01', '2026-12-31'));
    assert.deepEqual(resolvePeriod(pick('month', { month: '2028-02' }), TODAY), range('2028-02-01', '2028-02-29'));
    assert.deepEqual(resolvePeriod(pick('year'), TODAY), range('2026-01-01', '2026-12-31'));
    assert.deepEqual(resolvePeriod(pick('last12'), TODAY), range('2026-01-01', '2026-12-31'));
    assert.deepEqual(resolvePeriod(pick('last12'), '2026-03-31'), range('2025-04-01', '2026-03-31'));
  });

  test('personalizado incompleto, invertido o con el año a medio escribir → null', () => {
    const custom = (from, to) => resolvePeriod(pick('custom', { from, to }), TODAY);
    assert.deepEqual(custom('2026-12-15', '2027-02-28'), range('2026-12-15', '2027-02-28'));
    assert.deepEqual(custom('2026-12-15', '2026-12-15'), range('2026-12-15', '2026-12-15'));
    for (const [from, to] of [['', ''], ['2026-01-01', ''], ['', '2026-01-01'], ['2026-02-01', '2026-01-01'],
      ['0002-01-01', '2026-01-01'], ['2026-01-01', '20260-01-01'], ['2001-01-01', '2026-01-01']]) {
      assert.equal(custom(from, to), null, `${from} → ${to}`);
    }
  });

  test('diciembre 2026 se compara con diciembre 2025 o con noviembre', () => {
    const december = range('2026-12-01', '2026-12-31');
    assert.deepEqual(yearBefore(december), range('2025-12-01', '2025-12-31'));
    assert.deepEqual(periodBefore(december), range('2026-11-01', '2026-11-30'));
    assert.deepEqual(resolveComparison(december, 'other', pick('month', { month: '2026-03' }), TODAY), range('2026-03-01', '2026-03-31'));
    assert.equal(resolveComparison(december, 'none', pick('month'), TODAY), null);
  });

  test('febrero bisiesto y cruces de año', () => {
    assert.deepEqual(yearBefore(range('2028-02-01', '2028-02-29')), range('2027-02-01', '2027-02-28'));
    assert.deepEqual(yearBefore(range('2029-02-01', '2029-02-28')), range('2028-02-01', '2028-02-29'));
    assert.deepEqual(periodBefore(range('2026-12-01', '2027-02-28')), range('2026-09-01', '2026-11-30'));
    assert.deepEqual(periodBefore(range('2026-01-05', '2026-01-14')), range('2025-12-26', '2026-01-04'));
    assert.deepEqual(yearBefore(range('2026-12-15', '2027-01-10')), range('2025-12-15', '2026-01-10'));
  });

  test('nombres', () => {
    assert.equal(rangeLabel(range('2026-12-01', '2026-12-31')), 'diciembre 2026');
    assert.equal(rangeLabel(range('2026-01-01', '2026-12-31')), '2026');
    assert.equal(rangeLabel(range('2025-04-01', '2026-03-31')), 'abr 2025 – mar 2026');
    assert.equal(rangeLabel(range('2026-12-01', '2026-12-15')), '1/12/2026 – 15/12/2026');
  });

  test('meses de un rango, recortados', () => {
    assert.deepEqual(monthsOf(range('2026-12-15', '2027-02-10')), [
      range('2026-12-15', '2026-12-31'), range('2027-01-01', '2027-01-31'), range('2027-02-01', '2027-02-10'),
    ]);
    const context = monthsUntil(range('2026-12-01', '2026-12-31'), 13);
    assert.equal(context.length, 13);
    assert.deepEqual([context[0].start, context[12].end], ['2025-12-01', '2026-12-31']);
  });
});

describe('totales', () => {
  const guests = [
    guest('2026-12-01', '2026-12-03', 2, 100),
    guest('2026-12-31', '2027-01-04', 4, 400, { cabin_number: 2, source: '' }),
    guest('2025-12-10', '2025-12-12', 2, 80),
    guest('2026-11-29', '2026-12-02', 3, 90, { cabin_number: 2 }),
    guest('a confirmar', '', 0, 999),
  ];
  const expenses = [expense('2026-12-31', 30), expense('2026-12-05', 20, 'Agua'), expense('2027-01-01', 500), expense('2025-12-01', 10)];
  const of = (r, currency = 'USD') => summarize(guests, expenses, r, currency, [1, 2], TODAY);

  test('ingresos por fecha de entrada, con los dos extremos incluidos', () => {
    const december = of(range('2026-12-01', '2026-12-31'));
    assert.deepEqual([december.income, december.expenses, december.profit], [500, 50, 450]);
    assert.deepEqual([december.reservations, december.upcoming], [2, 1]);
    assert.equal(december.averageRate, 500 / 6);
    assert.deepEqual([...december.incomeByCabin], [['Cabaña 1', 100], ['Cabaña 2', 400]]);
    assert.deepEqual([...december.incomeBySource], [['Booking', 100], ['Sin especificar', 400]]);
    assert.deepEqual([...december.expensesByCategory], [['Limpieza', 30], ['Agua', 20]]);
    assert.equal(of(range('2026-12-01', '2026-12-31'), 'ARS').income, 500000);
  });

  test('ocupación: noches dentro del período, aunque la reserva empiece antes o termine después', () => {
    const december = of(range('2026-12-01', '2026-12-31'));
    // cabaña 1: 1 y 2 · cabaña 2: 1 (viene de noviembre) y 31
    assert.deepEqual([december.occupiedNights, december.availableNights], [4, 62]);
    const overlapping = [guest('2026-08-15', '2026-08-17', 2, 1), guest('2026-08-15', '2026-08-17', 2, 1), guest('2026-08-16', '2026-08-18', 2, 1)];
    assert.equal(occupiedNights(overlapping, 1, range('2026-08-01', '2026-08-31')), 3);
  });

  test('la suma de los meses coincide con el total del período', () => {
    const whole = range('2025-12-01', '2027-01-31');
    const months = monthsOf(whole).map((m) => of(m));
    for (const key of ['income', 'expenses', 'profit', 'reservations', 'occupiedNights']) {
      assert.equal(months.reduce((sum, m) => sum + m[key], 0), of(whole)[key], key);
    }
  });

  test('período sin nada cargado', () => {
    const empty = of(range('2024-12-01', '2024-12-31'));
    assert.deepEqual([empty.hasData, empty.income, empty.averageRate], [false, 0, null]);
  });
});

test('variaciones: sin porcentaje cuando la base es cero o negativa', () => {
  assert.deepEqual(changeBetween(150, 100), { diff: 50, percent: 50 });
  assert.deepEqual(changeBetween(0, 100), { diff: -100, percent: -100 });
  assert.deepEqual(changeBetween(100, 0), { diff: 100, percent: null });
  assert.deepEqual(changeBetween(50, -100), { diff: 150, percent: null });
});

test('el desglose une los conceptos de los dos períodos', () => {
  assert.deepEqual(breakdownRows(new Map([['A', 1], ['B', 5]]), new Map([['A', 2], ['C', 3]])), [
    { name: 'B', current: 5, base: 0 }, { name: 'A', current: 1, base: 2 }, { name: 'C', current: 0, base: 3 },
  ]);
});
