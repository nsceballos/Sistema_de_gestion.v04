import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateReservationsPdf, groupByCabin, PDF_COLUMNS, reservationCells } from '../src/lib/reservationsPdf.ts';

const TODAY = '2026-12-15';
const guest = (i, extra = {}) => ({
  id: `g${i}`, cabin_number: 1 + (i % 2), guest_name: `Huésped ${i}`, check_in_date: '2026-12-20', check_out_date: '2026-12-23',
  num_nights: 3, num_guests: 2, comments: '', cancelled_at: '', phone_number: '3515551234', total_amount_ars: 987654, ...extra,
});
const pages = async (guests) => (await generateReservationsPdf(guests, 'Reservas', TODAY)).pages;

test('columnas pedidas, en orden y a lo ancho de la hoja', () => {
  assert.deepEqual(PDF_COLUMNS.map((c) => c.title), ['Cabaña', 'Huésped', 'Entrada', 'Salida', 'Noches', 'Personas', 'Comentarios']);
  assert.equal(PDF_COLUMNS.reduce((sum, c) => sum + c.width, 0), 190);
  assert.deepEqual(reservationCells(guest(1, { comments: 'Llegan 22 hs 🎉' })), ['2', 'Huésped 1', '20/12/2026', '23/12/2026', '3', '2', 'Llegan 22 hs']);
  assert.deepEqual(reservationCells(guest(1, { guest_name: '', check_in_date: 'a confirmar' })).slice(1, 3), ['—', 'a confirmar']);
});

test('cada cabaña por separado, con sus reservas en el mismo orden', () => {
  const list = [1, 2, 3, 4, 5].map((i) => guest(i)); // impares: cabaña 2
  assert.deepEqual(groupByCabin(list).map(({ cabin, guests }) => [cabin, guests.map((g) => g.id)]), [[1, ['g2', 'g4']], [2, ['g1', 'g3', 'g5']]]);
  assert.deepEqual(groupByCabin([list[0]]).map((g) => g.cabin), [2]);
});

test('una temporada entra en una hoja; más reservas siguen en otra', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => guest(i, i % 3 ? { check_in_date: '2026-11-01', check_out_date: '2026-11-04' } : {}));
  assert.equal(await pages(many(1)), 1);
  assert.equal(await pages(many(40)), 1);
  assert.ok((await pages(many(120))) <= 3);
});

test('un comentario larguísimo se reparte, no se corta', async () => {
  assert.ok((await pages([guest(1, { comments: 'palabra '.repeat(1500) })])) > 1);
});
