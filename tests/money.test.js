import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { commissionPercent, incomeOf, SHARED_EXPENSES, summarize } from '../src/lib/finance.ts';
import { dateThisMonth, pendingRecurring } from '../src/lib/recurring.ts';
import { conceptAmount, paymentConcept } from '../src/lib/receipts.ts';
import { buildAgenda, findOverlaps, getReservationStatus, sortForList, unsettledPast } from '../src/lib/reservations.ts';

const TODAY = '2026-12-15';
const BOOKING = [{ id: 'Booking', percent: 15 }];
const december = { start: '2026-12-01', end: '2026-12-31' };
const guest = (id, extra = {}) => ({
  id, cabin_number: 1, source: 'Booking', check_in_date: '2026-12-01', check_out_date: '2026-12-03', num_nights: 2,
  total_amount_usd: 100, total_amount_ars: 100000, balance_ars: 0, balance_usd: 0, deposit_ars: 0,
  commission_percent: null, cancelled_at: '', retained_ars: 0, payments: [], ...extra,
});
const expense = (id, date, extra = {}) => ({
  id, expense_date: date, category: 'Internet', amount_usd: 20, amount_ars: 20000, description: '', cabin_number: null,
  recurring: false, created_at: '', ...extra,
});

describe('comisiones y cobros en el resumen', () => {
  const of = (guests, expenses = [], currency = 'USD') => summarize(guests, expenses, december, currency, [1, 2], TODAY, BOOKING);

  test('sólo Booking descuenta comisión; la propia de la reserva manda', () => {
    assert.equal(commissionPercent(guest('a'), BOOKING), 15);
    assert.equal(commissionPercent(guest('a', { commission_percent: 0 }), BOOKING), 0);
    assert.equal(commissionPercent(guest('a', { commission_percent: 12 }), BOOKING), 12);
    for (const source of ['Airbnb', 'Directo', '']) assert.equal(commissionPercent(guest('a', { source }), BOOKING), 0);
  });

  test('la comisión es un gasto más: ingresos − gastos = ganancia', () => {
    const result = of([guest('a'), guest('b', { source: 'Airbnb', cabin_number: 2 })], [expense('e', '2026-12-05')]);
    assert.deepEqual([result.income, result.commissions, result.expenses, result.profit], [200, 15, 35, 165]);
    assert.deepEqual([...result.expensesByCategory], [['Comisión Booking', 15], ['Internet', 20]]);
  });

  test('por cobrar', () => {
    const result = of([guest('a', { balance_ars: 75000, balance_usd: 75 }), guest('b')]);
    assert.deepEqual([result.income, result.pending], [200, 75]);
  });

  test('una cancelada sólo suma lo que no se devolvió, sin noches ni comisión', () => {
    const cancelled = guest('a', { cancelled_at: '2026-11-20', retained_ars: 30000, balance_ars: 70000, balance_usd: 70 });
    assert.deepEqual([incomeOf(cancelled, 'ARS'), incomeOf(cancelled, 'USD')], [30000, 30]);
    const result = of([cancelled, guest('b', { cabin_number: 2 })]);
    assert.deepEqual([result.income, result.pending, result.reservations, result.occupiedNights, result.commissions, result.averageRate], [130, 0, 1, 2, 15, 50]);
    const refunded = of([{ ...cancelled, retained_ars: 0 }]);
    assert.deepEqual([refunded.hasData, refunded.incomeBySource.size], [false, 0]);
  });

  test('la ganancia por cabaña reparte los gastos compartidos y suma la ganancia total', () => {
    const result = of([guest('a'), guest('b', { cabin_number: 2, source: 'Directo' })], [expense('e', '2026-12-05'), expense('f', '2026-12-06', { cabin_number: 2, amount_usd: 7 })]);
    assert.deepEqual([...result.expensesByCabin], [[SHARED_EXPENSES, 20], ['Cabaña 2', 7]]);
    assert.deepEqual([...result.profitByCabin], [['Cabaña 1', 75], ['Cabaña 2', 83]]);
    assert.equal(result.profit, 158);
    assert.equal(result.hasCabinExpenses, true);
  });
});

test('canceladas: liberan la cabaña, salen de la agenda y van al final', () => {
  const cancelled = guest('x', { check_in_date: '2026-12-16', check_out_date: '2026-12-18', cancelled_at: '2026-12-01' });
  const next = guest('y', { check_in_date: '2026-12-20', check_out_date: '2026-12-22' });
  assert.equal(getReservationStatus(cancelled, TODAY), 'cancelled');
  assert.deepEqual(findOverlaps([cancelled], { cabin: 1, checkIn: '2026-12-16', checkOut: '2026-12-17' }), []);
  assert.deepEqual(buildAgenda([cancelled], TODAY), []);
  assert.deepEqual(sortForList([cancelled, next, guest('z')], TODAY).map((g) => g.id), ['y', 'x', 'z']);
});

test('saldos por confirmar: sólo finalizadas vigentes con saldo', () => {
  const owes = { balance_ars: 10 };
  const list = [guest('a', owes), guest('b'), guest('c', { ...owes, cancelled_at: '2026-12-01' }), guest('d', { ...owes, check_in_date: '2026-12-14', check_out_date: '2026-12-15' })];
  assert.deepEqual(unsettledPast(list, TODAY).map((g) => g.id), ['a']);
});

describe('gastos mensuales', () => {
  test('recuerda los que faltan este mes', () => {
    const list = [expense('nov', '2026-11-10', { recurring: true }), expense('oct', '2026-10-10', { recurring: true })];
    assert.deepEqual(pendingRecurring(list, TODAY).map((e) => e.id), ['nov']);
    assert.deepEqual(pendingRecurring([...list, expense('dic', '2026-12-02', { recurring: true })], TODAY), []);
  });
  test('deja de recordar si el último ya no se repite, y distingue cabaña y descripción', () => {
    assert.deepEqual(pendingRecurring([expense('a', '2026-10-01', { recurring: true }), expense('b', '2026-11-01')], TODAY), []);
    const list = [expense('a', '2026-11-05', { recurring: true, cabin_number: 1 }), expense('b', '2026-12-05', { recurring: true, cabin_number: 2 })];
    assert.deepEqual(pendingRecurring(list, TODAY).map((e) => e.id), ['a']);
    assert.deepEqual(pendingRecurring([expense('a', 'a confirmar', { recurring: true })], TODAY), []);
  });
  test('propone el mismo día, sin pasarse del mes ni de hoy', () => {
    assert.equal(dateThisMonth(expense('a', '2026-11-10'), TODAY), '2026-12-10');
    assert.equal(dateThisMonth(expense('a', '2026-11-20'), TODAY), TODAY);
    assert.equal(dateThisMonth(expense('a', '2026-01-31'), '2026-02-28'), '2026-02-28');
  });
});

test('recibo de un cobro', () => {
  const payments = [{ id: 'p1', amount_ars: 30000 }, { id: 'p2', amount_ars: 40000 }];
  const g = guest('a', { deposit_ars: 30000, payments });
  assert.deepEqual(payments.map((p) => paymentConcept(g, p)), ['partial', 'balance']);
  assert.equal(paymentConcept({ ...g, balance_ars: 5 }, payments[1]), 'partial');
  assert.equal(paymentConcept(g, { id: 'p', amount_ars: 100000 }), 'total');
  assert.equal(conceptAmount('balance', g), 70000);
  assert.equal(conceptAmount('balance', { ...g, balance_ars: 25000 }), 25000);
});
