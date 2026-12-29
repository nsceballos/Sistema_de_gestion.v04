import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { channelBlocks, reviewChannels } from '../src/lib/channels.ts';

const TODAY = '2026-12-29';
const day = (n) => `2027-01-${String(n).padStart(2, '0')}`;
const event = (a, b, extra = {}) => ({ start: day(a), end: day(b), kind: 'reserved', url: '', ignored: false, ...extra });
const calendar = (source, events, extra = {}) => ({ id: `${source}-1`, source, cabin_number: 1, export_path: '', connected: true, error: '', events, ...extra });
const guest = (id, source, a, b, extra = {}) => ({ id, source, cabin_number: 1, check_in_date: day(a), check_out_date: day(b), guest_name: id, cancelled_at: '', ...extra });
const review = (calendars, guests = []) => reviewChannels(calendars, guests, TODAY).map((i) => [i.kind, i.source, i.start, i.guest?.id ?? i.otherSource]);

describe('novedades de los canales', () => {
  test('una reserva del canal sin cargar', () => {
    assert.deepEqual(review([calendar('Booking', [event(3, 6)])]), [['new', 'Booking', day(3), null]]);
    assert.deepEqual(review([calendar('Booking', [event(3, 6)])], [guest('a', 'Booking', 3, 6, { cabin_number: 2 })])[0][0], 'new');
  });

  test('cargada con las mismas fechas, o repetida por el canal: sin avisos', () => {
    const own = guest('a', 'Booking', 3, 6);
    assert.deepEqual(review([calendar('Booking', [event(3, 6)])], [own]), []);
    // La directa cierra Booking; Booking la devuelve como fecha ocupada
    assert.deepEqual(review([calendar('Booking', [event(3, 6)])], [guest('d', 'Directo', 3, 6)]), []);
    // Dos seguidas que el canal informa juntas
    assert.deepEqual(review([calendar('Booking', [event(3, 9)])], [own, guest('b', 'Directo', 6, 9)]), []);
    // La de Airbnb sin cargar cierra Booking: un solo aviso
    assert.deepEqual(review([calendar('Airbnb', [event(3, 6)]), calendar('Booking', [event(3, 6)])]), [['new', 'Airbnb', day(3), null]]);
    // En curso: el canal puede informarla desde hoy
    const stay = { ...own, check_in_date: '2026-12-27' };
    assert.deepEqual(review([calendar('Booking', [event(1, 6, { start: TODAY })])], [stay]), []);
  });

  test('fechas distintas', () => {
    assert.deepEqual(review([calendar('Booking', [event(3, 7)])], [guest('a', 'Booking', 3, 6)]), [['dates', 'Booking', day(3), 'a']]);
    assert.equal(review([calendar('Booking', [event(3, 7)])], [guest('a', '', 3, 6)])[0][0], 'dates');
  });

  test('reserva doble: con una de otro canal, aunque quede adentro, o entre dos sin cargar', () => {
    assert.deepEqual(review([calendar('Booking', [event(5, 8)])], [guest('d', 'Directo', 3, 6)]), [['conflict', 'Booking', day(5), 'd']]);
    assert.deepEqual(review([calendar('Booking', [event(4, 5)])], [guest('d', 'Directo', 3, 8)]), [['conflict', 'Booking', day(4), 'd']]);
    assert.deepEqual(review([calendar('Airbnb', [event(3, 6)]), calendar('Booking', [event(5, 8)])]).map(([k, s, , o]) => [k, s, o]), [['conflict', 'Booking', 'Airbnb'], ['new', 'Airbnb', null]]);
    // Salir el día que entra otro no es superposición
    assert.deepEqual(review([calendar('Booking', [event(6, 8)])], [guest('d', 'Directo', 3, 6)])[0][0], 'new');
  });

  test('cargada pero el canal ya no la tiene', () => {
    const own = guest('a', 'Booking', 3, 6);
    assert.deepEqual(review([calendar('Booking', [])], [own]), [['missing', 'Booking', day(3), 'a']]);
    for (const extra of [{ connected: false }, { error: 'x' }]) assert.deepEqual(review([calendar('Booking', [], extra)], [own]), []);
    const quiet = [guest('d', 'Directo', 3, 6), { ...own, cancelled_at: TODAY }, { ...own, check_in_date: TODAY }, { ...own, check_in_date: '2028-01-03', check_out_date: '2028-01-06' }];
    assert.deepEqual(review([calendar('Booking', [])], quiet), []);
  });

  test('cierres de Airbnb y los marcados como "No es una reserva" no avisan', () => {
    assert.deepEqual(review([calendar('Airbnb', [event(3, 6, { kind: 'blocked' })]), calendar('Booking', [event(10, 12, { ignored: true })])]), []);
  });
});

test('una reserva bien cargada no se marca aunque otra se pise con ella', () => {
  const calendars = [calendar('Booking', [event(3, 6)]), calendar('Airbnb', [event(5, 9)])];
  const own = [guest('a', 'Booking', 3, 6)];
  assert.deepEqual(review(calendars, own), [['conflict', 'Airbnb', day(5), 'a']]);
  assert.deepEqual(channelBlocks(calendars, own, TODAY).map((b) => [b.source, b.guest]), [['Airbnb', null]]);
  assert.equal(channelBlocks([calendar('Booking', [event(3, 7)])], own, TODAY)[0].guest.id, 'a');
});

test('bloques del calendario: lo ocupado que no se ve como reserva, sin repetir', () => {
  const calendars = [
    calendar('Booking', [event(3, 6), event(10, 12), event(20, 22, { ignored: true })]),
    calendar('Airbnb', [event(3, 6), event(10, 12, { kind: 'blocked' }), event(15, 17, { kind: 'blocked' }), event(25, 27)]),
  ];
  assert.deepEqual(channelBlocks(calendars, [guest('a', 'Airbnb', 25, 27)], TODAY).map((b) => [b.source, b.start, b.reservation]), [
    ['Airbnb', day(3), true], ['Booking', day(10), true], ['Airbnb', day(15), false], ['Booking', day(20), false],
  ]);
});
