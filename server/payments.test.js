import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPaidWithinTotal, computeBalances, findOverlap, groupPayments, normalizeExpenseInput, normalizeGuestInput,
  normalizePaymentInput, normalizeRetained, parseExpense, readCommissions, readPercent,
} from './validation.js';

const row = { id: 'g1', total_amount_ars: '280.000', total_amount_usd: '200', deposit_ars: '70000', deposit_usd: '50', check_in_date: '2026-12-01', check_out_date: '2026-12-04' };
const paid = (...amounts) => amounts.map((amount_ars, i) => ({ id: `p${i}`, amount_ars }));

describe('cobros', () => {
  test('el saldo descuenta la seña y los cobros', () => {
    assert.deepEqual([computeBalances(row).balance_ars, computeBalances(row).balance_usd, computeBalances(row).paid_ars], [210000, 150, 70000]);
    const partial = computeBalances(row, paid(140000));
    assert.deepEqual([partial.balance_ars, partial.balance_usd, partial.paid_ars], [70000, 50, 210000]);
    const full = computeBalances(row, paid(140000.1, 69999.9));
    assert.deepEqual([full.balance_ars, full.balance_usd], [0, 0]);
  });

  test('una fila vieja, sin las columnas nuevas, queda vigente y sin comisión propia', () => {
    const guest = computeBalances(row);
    assert.deepEqual([guest.commission_percent, guest.cancelled_at, guest.retained_ars, guest.payments], [null, '', 0, []]);
  });

  test('valida monto, fecha y forma de pago', () => {
    const guest = computeBalances(row);
    const input = { payment_date: '2026-12-01', amount_ars: 210000, method: 'Efectivo' };
    assert.deepEqual(normalizePaymentInput(input, guest).value, { payment_date: '2026-12-01', amount_ars: 210000, method: 'Efectivo', note: '' });
    assert.match(normalizePaymentInput({ ...input, amount_ars: 210001 }, guest).error, /no puede superar el saldo/);
    assert.match(normalizePaymentInput({ ...input, amount_ars: 0 }, guest).error, /mayor a 0/);
    assert.match(normalizePaymentInput({ ...input, amount_ars: 'x' }, guest).error, /mayor a 0/);
    assert.match(normalizePaymentInput({ ...input, payment_date: '2026-02-30' }, guest).error, /fecha/);
    assert.match(normalizePaymentInput({ ...input, method: 'Cheque' }, guest).error, /forma de pago/);
    // Un doble toque no lo registra dos veces
    assert.match(normalizePaymentInput(input, computeBalances(row, paid(210000))).error, /ya está cobrada/);
    assert.match(normalizePaymentInput(input, computeBalances({ ...row, cancelled_at: '2026-11-01' })).error, /cancelada/);
  });

  test('agrupa por reserva, del más viejo al más nuevo', () => {
    const groups = groupPayments([
      { id: 'b', guest_id: 'g1', payment_date: '5/12/2026', amount_ars: '10.000' },
      { id: 'a', guest_id: 'g1', payment_date: '2026-12-01', amount_ars: 5 },
      { id: 'c', guest_id: 'g2', payment_date: '2026-12-01', amount_ars: 1 },
    ]);
    assert.deepEqual(groups.get('g1').map(p => [p.id, p.amount_ars]), [['a', 5], ['b', 10000]]);
    assert.equal(groups.get('g2').length, 1);
  });

  test('el total no puede quedar por debajo de lo cobrado', () => {
    assert.equal(checkPaidWithinTotal({ total_amount_ars: 100, deposit_ars: 50 }, paid(50)), null);
    assert.match(checkPaidWithinTotal({ total_amount_ars: 99, deposit_ars: 50 }, paid(50)), /lo cobrado/);
    assert.equal(checkPaidWithinTotal({ total_amount_ars: 10, deposit_ars: 10 }, []), null);
  });
});

describe('cancelaciones', () => {
  test('lo que queda no puede superar lo cobrado', () => {
    const guest = computeBalances(row);
    assert.equal(normalizeRetained(70000, guest).value, 70000);
    assert.equal(normalizeRetained('', guest).value, 0);
    assert.match(normalizeRetained(70001, guest).error, /más de lo que se cobró/);
    assert.match(normalizeRetained(-1, guest).error, /mayor o igual a 0/);
  });

  test('una reserva cancelada libera las fechas', () => {
    const candidate = { cabin_number: 1, check_in_date: '2026-12-02', check_out_date: '2026-12-03' };
    assert.equal(findOverlap(candidate, [row])?.id, 'g1');
    assert.equal(findOverlap(candidate, [{ ...row, cancelled_at: '2026-11-20' }]), null);
  });
});

describe('comisiones', () => {
  test('Booking cobra 15% salvo que la planilla diga otra cosa', () => {
    assert.deepEqual(readCommissions([]), [{ id: 'Booking', percent: 15 }]);
    assert.deepEqual(readCommissions([{ id: 'Booking', percent: '17,5' }, { id: 'Airbnb', percent: '3' }]), [{ id: 'Booking', percent: 17.5 }]);
    assert.deepEqual(readCommissions([{ id: 'Booking', percent: '0' }]), [{ id: 'Booking', percent: 0 }]);
  });

  test('porcentaje: vacío no es cero', () => {
    assert.deepEqual([readPercent('').value, readPercent(0).value, readPercent(15.555).value], [null, 0, 15.56]);
    assert.match(readPercent(101).error, /entre 0 y 100/);
    const body = { check_in_date: '2026-12-01', check_out_date: '2026-12-02', cabin_number: 1, num_guests: 1 };
    assert.equal(normalizeGuestInput({ ...body, commission_percent: 12 }).value.commission_percent, 12);
    assert.match(normalizeGuestInput({ ...body, commission_percent: 'x' }).error, /comisión/);
  });
});

test('gastos: cabaña y repetición mensual', () => {
  const body = { expense_date: '2026-12-01', category: 'Internet', amount_ars: 1 };
  const { value } = normalizeExpenseInput({ ...body, cabin_number: 2, recurring: true });
  assert.deepEqual([value.cabin_number, value.recurring], [2, 'mensual']);
  assert.match(normalizeExpenseInput({ ...body, cabin_number: 3 }).error, /cabaña/);
  assert.deepEqual([parseExpense(value).cabin_number, parseExpense(value).recurring], [2, true]);
  assert.deepEqual([parseExpense({}).cabin_number, parseExpense({}).recurring], [null, false]);
});
