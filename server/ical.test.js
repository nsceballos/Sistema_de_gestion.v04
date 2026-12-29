import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildCalendar, busyFor, isChannelUrl, normalizeChannelUrl, parseCalendar, readChannelEvents, todayInArgentina } from './ical.js';

const TODAY = '2026-12-29';
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap(e => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const event = (start, end, summary, ...more) => [`DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${summary}`, ...more];

describe('lectura', () => {
  test('Airbnb: distingue reservas de cierres y rescata el enlace partido en dos líneas', () => {
    const text = ics(
      event('20270103', '20270106', 'Reserved', 'DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/de', ' tails/HMABC\\nPhone Number (Last 4 Digits): 1234'),
      event('20270110', '20270112', 'Airbnb (Not available)'),
      event('20261201', '20261229', 'Reserved'),
    );
    assert.deepEqual(readChannelEvents('Airbnb', text, TODAY), [
      { start: '2027-01-03', end: '2027-01-06', kind: 'reserved', url: 'https://www.airbnb.com/hosting/reservations/details/HMABC' },
      { start: '2027-01-10', end: '2027-01-12', kind: 'blocked', url: '' },
    ]);
  });

  test('Booking escribe lo mismo para todo: cuenta como reserva', () => {
    const [found] = readChannelEvents('Booking', ics(event('20270103', '20270106', 'CLOSED - Not available')), TODAY);
    assert.equal(found.kind, 'reserved');
  });

  test('horarios, eventos sin salida, cancelados y alarmas', () => {
    const text = ics(
      ['DTSTART;TZID="America/Argentina/Cordoba":20270103T150000', 'DTEND:20270106T100000Z', 'BEGIN:VALARM', 'SUMMARY:x', 'END:VALARM', 'SUMMARY:a'],
      ['DTSTART:20270110'],
      [...event('20270120', '20270122', 'b'), 'STATUS:CANCELLED'],
      ['DTSTART:basura'],
    );
    assert.deepEqual(parseCalendar(text).map(e => [e.start, e.end, e.summary]), [['2027-01-03', '2027-01-06', 'a'], ['2027-01-10', '2027-01-11', '']]);
  });

  test('una página web no es un calendario; uno vacío sí', () => {
    assert.throws(() => parseCalendar('<!doctype html><html></html>'));
    assert.throws(() => parseCalendar(''));
    assert.deepEqual(parseCalendar(ics()), []);
  });

  test('un enlace a otro sitio dentro del evento se descarta', () => {
    const [found] = readChannelEvents('Airbnb', ics(event('20270103', '20270106', 'Reserved', 'DESCRIPTION:https://malo.example/x')), TODAY);
    assert.equal(found.url, '');
  });
});

test('sólo se aceptan direcciones del canal', () => {
  for (const url of ['https://www.airbnb.com.ar/calendar/ical/1.ics?s=x', 'https://www.airbnb.com/calendar/ical/1.ics', 'https://airbnb.es/x']) assert.ok(isChannelUrl('Airbnb', url), url);
  for (const url of ['https://ical.booking.com/v1/export?t=x', 'https://admin.booking.com/x.ics']) assert.ok(isChannelUrl('Booking', url), url);
  for (const url of ['https://booking.com.malo.net/x', 'https://malobooking.com/x', 'http://ical.booking.com/x', 'https://ical.booking.com:8080/x', 'https://a@ical.booking.com/x', 'https://169.254.169.254/', 'file:///etc/passwd', 'x', '']) {
    assert.equal(isChannelUrl('Booking', url), false, url);
  }
  assert.equal(isChannelUrl('Booking', 'https://www.airbnb.com/x'), false);
  assert.equal(normalizeChannelUrl('Booking', ' webcal://ical.booking.com/v1/export?t=x ').value, 'https://ical.booking.com/v1/export?t=x');
  assert.match(normalizeChannelUrl('Booking', 'https://www.airbnb.com/x').error, /no es de Booking/);
});

describe('calendario para los canales', () => {
  const guest = (source, start, end, extra = {}) => ({ source, cabin_number: '1', check_in_date: start, check_out_date: end, guest_name: 'Ana Privada', phone_number: '351555', ...extra });
  const booking1 = { source: 'Booking', cabin_number: 1 };

  test('incluye lo de los demás, nunca lo propio, lo cancelado, lo pasado ni lo de la otra cabaña', () => {
    const guests = [
      guest('Directo', '2027-01-03', '2027-01-06'), guest('', '2027-02-01', '2027-02-02'), guest('Booking', '2027-01-10', '2027-01-12'),
      guest('Directo', '2027-01-15', '2027-01-16', { cancelled_at: '2026-12-01' }), guest('Directo', '2026-12-20', '2026-12-29'),
      guest('Directo', '2027-01-20', '2027-01-22', { cabin_number: '2' }), guest('Airbnb', '28/12/2026', '2/1/2027'), guest('Directo', 'x', 'y'),
    ];
    const events = [
      { start: '2027-01-03', end: '2027-01-06', kind: 'reserved' }, { start: '2027-03-01', end: '2027-03-04', kind: 'reserved' },
      { start: '2027-04-01', end: '2027-04-04', kind: 'blocked' }, // puede ser el eco de este mismo calendario
    ];
    assert.deepEqual(busyFor(booking1, guests, events, TODAY).map(b => `${b.start} ${b.end}`), [
      '2026-12-28 2027-01-02', '2027-01-03 2027-01-06', '2027-02-01 2027-02-02', '2027-03-01 2027-03-04',
    ]);
  });

  test('se puede volver a leer y no lleva datos del huésped', () => {
    const text = buildCalendar(booking1, busyFor(booking1, [guest('Directo', '2027-01-03', '2027-01-06')], [], TODAY));
    assert.deepEqual(parseCalendar(text).map(e => [e.start, e.end, e.summary]), [['2027-01-03', '2027-01-06', 'No disponible']]);
    assert.doesNotMatch(text, /Ana|351555|Directo/);
    assert.match(text, /^BEGIN:VCALENDAR\r\n/);
    assert.match(text, /DTSTAMP:\d{8}T\d{6}Z\r\n/);
  });
});

test('hoy en Argentina, aunque en el servidor ya sea mañana', () => {
  assert.equal(todayInArgentina(new Date('2026-12-30T02:00:00Z')), TODAY);
});
