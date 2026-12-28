import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { caretFromRight, formatAmountValue, readPastedAmount, readTypedAmount } from '../src/lib/amountInput.ts';
import { toWhatsAppPhone } from '../src/lib/phone.ts';
import { buildMessage, buildWhatsAppUrl, messageKind } from '../src/lib/whatsapp.ts';
import { buildAgenda, cabinsToday, findOverlaps, freeCabins, matchesSearch, sortForList } from '../src/lib/reservations.ts';

/** Simula teclear carácter por carácter, como lo hace el campo */
function type(keys) {
  let state = { text: '', value: '', pendingDot: false };
  for (const key of keys) state = readTypedAmount(state.text + key, state.pendingDot || key === '.');
  return state;
}

describe('campo de monto', () => {
  test('agrupa los miles mientras se escribe', () => {
    assert.deepEqual(type('150000'), { text: '150.000', value: '150000', pendingDot: false });
    assert.equal(type('1500000').text, '1.500.000');
    assert.equal(type('0150').value, '150');
  });
  test('la coma es decimal y se admiten dos', () => {
    assert.deepEqual(type('1487,505'), { text: '1.487,50', value: '1487.50', pendingDot: false });
    assert.equal(type(',5').value, '0.5');
  });
  test('un punto escrito a mano es de miles o decimal según lo que sigue', () => {
    assert.equal(type('150.000').value, '150000');
    assert.equal(type('1.500.000').value, '1500000');
    assert.equal(type('1487.5').value, '1487.5');
    assert.equal(type('1487.').value, '1487');
  });
  test('borrar un dígito no convierte los miles en decimales', () => {
    assert.deepEqual(readTypedAmount('150.00', false), { text: '15.000', value: '15000', pendingDot: false });
  });
  test('vacío y texto', () => {
    assert.equal(readTypedAmount('', false).value, '');
    assert.equal(readTypedAmount('abc-', false).value, '');
  });
  test('formato y pegado', () => {
    assert.equal(formatAmountValue('150000.5'), '150.000,5');
    assert.equal(formatAmountValue(''), '');
    assert.equal(formatAmountValue('0'), '0');
    for (const [raw, value] of [['$ 150.000,50', '150000.50'], ['150000.50', '150000.50'], ['150,000.50', '150000.50'], ['150.000', '150000'], ['1.500.000', '1500000'], ['hola', '']]) {
      assert.equal(readPastedAmount(raw), value, raw);
    }
  });
  test('el cursor conserva su lugar', () => {
    assert.equal(caretFromRight('150.000', 0), 7);
    assert.equal(caretFromRight('1.500.000', 6), 2);
  });
});

describe('teléfono para WhatsApp', () => {
  const cases = {
    '0351 15 555-1234': '5493515551234', '351 555 1234': '5493515551234', '351 15 5551234': '5493515551234',
    '03541 15 551234': '5493541551234', '11 5555-1234': '5491155551234', '011 15 5555 1234': '5491155551234',
    '15 5555-1234': '5491155551234', '+54 9 351 555-1234': '5493515551234', '+54 351 555-1234': '5493515551234',
    '5493515551234': '5493515551234', '54 351 15 555 1234': '5493515551234', '9 351 555 1234': '5493515551234',
    '+598 99 123 456': '59899123456', '+1 305 555 1234': '13055551234', '0055 11 91234-5678': '5511912345678',
    '56 9 1234 5678': '56912345678',
  };
  for (const [raw, number] of Object.entries(cases)) {
    test(raw, () => assert.deepEqual(toWhatsAppPhone(raw), { status: 'ok', number }));
  }
  test('sin código de área no inventa un número', () => {
    for (const raw of ['555-1234', '15 555-1234', '123']) assert.equal(toWhatsAppPhone(raw).status, 'incomplete', raw);
    assert.equal(toWhatsAppPhone(' ').status, 'empty');
  });
});

const guest = (id, check_in_date, check_out_date, cabin_number = 1, extra = {}) => ({
  id, check_in_date, check_out_date, cabin_number, guest_name: id, phone_number: '3515551234', num_guests: 2,
  num_nights: 3, balance_ars: 210000, source: 'Directo', comments: '', ...extra,
});
const TODAY = '2026-12-28';

describe('mensaje según la fecha', () => {
  const kinds = [
    ['2027-01-10', '2027-01-13', 'confirmation'], ['2026-12-29', '2027-01-02', 'tomorrow'], ['2026-12-28', '2026-12-30', 'arrival'],
    ['2026-12-26', '2026-12-31', 'stay'], ['2026-12-26', '2026-12-29', 'checkout'], ['2026-12-26', '2026-12-28', 'checkout'],
    ['2026-12-20', '2026-12-27', 'thanks'],
  ];
  for (const [from, to, kind] of kinds) test(`${from} a ${to}: ${kind}`, () => assert.equal(messageKind(guest('Ana', from, to), TODAY), kind));

  test('la confirmación lleva fechas y saldo; "hoy" sólo el día de llegada', () => {
    const text = buildMessage(guest('Ana', '2027-01-10', '2027-01-13'), TODAY);
    assert.match(text, /^Hola Ana! Les confirmamos su reserva en la Cabaña 1, del domingo 10 de enero al miércoles 13 de enero \(3 noches, 2 personas\)\.\nEl saldo a abonar es de \$210\.000\./);
    assert.doesNotMatch(text, /hoy/);
    assert.match(buildMessage(guest('Ana', TODAY, '2026-12-30'), TODAY), /Los esperamos hoy/);
  });
  test('no menciona el saldo en Booking ni Airbnb', () => {
    assert.doesNotMatch(buildMessage(guest('Ana', '2027-01-10', '2027-01-13', 1, { source: 'Booking' }), TODAY), /saldo/);
  });
  test('sin teléfono completo no hay enlace', () => {
    assert.equal(buildWhatsAppUrl(guest('Ana', TODAY, '2026-12-30', 1, { phone_number: '555-1234' }), TODAY), null);
  });
});

describe('listado, búsqueda y agenda', () => {
  const a = guest('Lejana', '2027-02-01', '2027-02-04');
  const b = guest('Mañana', '2026-12-29', '2027-01-02', 2);
  const c = guest('En curso', '2026-12-26', '2026-12-28');
  const d = guest('Vieja', '2026-03-01', '2026-03-04');
  const e = guest('Reciente', '2026-12-10', '2026-12-13');
  const all = [a, b, c, d, e];
  const ids = (list) => list.map((g) => g.id);

  test('la llegada más próxima arriba y las finalizadas al final', () => {
    assert.deepEqual(ids(sortForList(all, TODAY)), ['En curso', 'Mañana', 'Lejana', 'Reciente', 'Vieja']);
    assert.equal(all[0], a); // no modifica la lista original
  });
  test('busca por nombre sin tildes, teléfono y comentario', () => {
    const ana = guest('Ana Núñez', TODAY, '2026-12-30', 1, { phone_number: '0351 15 555-1234', comments: 'Llega tarde' });
    for (const query of ['nunez', 'ANA', '555 12', '5551234', 'tarde', 'ana nuñez', '']) assert.equal(matchesSearch(ana, query), true, query);
    for (const query of ['pedro', '999999']) assert.equal(matchesSearch(ana, query), false, query);
  });
  test('salir el día que entra otro no es superposición', () => {
    assert.equal(findOverlaps(all, { cabin: 1, checkIn: '2026-12-28', checkOut: '2026-12-30' }).length, 0);
    assert.deepEqual(ids(findOverlaps(all, { cabin: 1, checkIn: '2026-12-27', checkOut: '2026-12-30' })), ['En curso']);
    assert.equal(findOverlaps(all, { cabin: 1, checkIn: '2026-12-27', checkOut: '2026-12-30', excludeId: 'En curso' }).length, 0);
    assert.deepEqual(freeCabins(all, '2026-12-30'), [1]);
  });
  test('agenda de 7 días', () => {
    const agenda = buildAgenda(all, TODAY);
    assert.deepEqual(agenda.map((day) => [day.date, ids(day.arrivals), ids(day.departures)]), [
      ['2026-12-28', [], ['En curso']], ['2026-12-29', ['Mañana'], []], ['2027-01-02', [], ['Mañana']],
    ]);
  });
  test('estado de cada cabaña hoy: el día de salida ya no duermen', () => {
    const [one, two] = cabinsToday(all, TODAY);
    assert.deepEqual([ids(one.staying), ids(one.leaving), one.next.id], [[], ['En curso'], 'Lejana']);
    assert.deepEqual([ids(two.staying), two.next.id], [[], 'Mañana']);
  });
});
