// Calendarios iCal de Booking y Airbnb: funciones puras, sin red ni planilla.
import { CABINS, isCancelled, isValidDateString, toCabinNumber, toDateKey } from './validation.js';

export const CHANNELS = ['Booking', 'Airbnb'];

/** Un calendario por canal y cabaña: { id: 'Booking-1', source: 'Booking', cabin_number: 1 } */
export const CALENDARS = CHANNELS.flatMap(source =>
  CABINS.map(cabin => ({ id: `${source}-${cabin}`, source, cabin_number: cabin })));

const HOSTS = {
  Booking: /^([a-z0-9-]+\.)*booking\.com$/,
  Airbnb: /^(www\.)?airbnb\.(com(\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2}|cat)$/,
};

/** Fecha de hoy en Argentina (el servidor corre en UTC) */
export const todayInArgentina = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Cordoba' }).format(now);

/** true si la dirección es del propio canal. El servidor no pide ninguna otra */
export function isChannelUrl(source, raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.port && !url.username && HOSTS[source].test(url.hostname);
  } catch {
    return false;
  }
}

/** Valida el enlace pegado por el usuario. Devuelve { value } o { error } */
export function normalizeChannelUrl(source, raw) {
  const text = String(raw ?? '').trim().replace(/^webcal:/i, 'https:').replace(/^http:/i, 'https:');
  if (!isChannelUrl(source, text)) {
    return { error: `Ese enlace no es de ${source}. Copiá el que ${source} te da para exportar el calendario.` };
  }
  return { value: text };
}

const addDays = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const toISODate = raw => {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(raw ?? '');
  const iso = match ? `${match[1]}-${match[2]}-${match[3]}` : '';
  return isValidDateString(iso) ? iso : null;
};

const unescapeText = text => text.replace(/\\([\\;,nN])/g, (_, ch) => (ch.toLowerCase() === 'n' ? '\n' : ch));

/**
 * Lee un archivo iCal y devuelve lo que ocupa cada evento: { start, end, summary, description }.
 * `end` es el día de salida. Lanza un error si el texto no es un calendario.
 */
export function parseCalendar(text) {
  // Una línea que empieza con espacio continúa la anterior
  const lines = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (lines.find(line => line.trim())?.trim().toUpperCase() !== 'BEGIN:VCALENDAR') {
    throw new Error('La respuesta no es un calendario');
  }

  const events = [];
  let fields = null;
  let nested = 0;
  for (const line of lines) {
    const match = /^([A-Za-z0-9-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/.exec(line);
    if (!match) continue;
    const name = match[1].toUpperCase();
    const value = match[3].trim();
    if (name === 'BEGIN' && value.toUpperCase() === 'VEVENT') {
      fields = {};
      nested = 0;
    } else if (!fields) {
      continue;
    } else if (name === 'BEGIN') {
      nested += 1; // Un VALARM adentro del evento
    } else if (name === 'END' && nested > 0) {
      nested -= 1;
    } else if (name === 'END') {
      const start = toISODate(fields.DTSTART);
      const end = toISODate(fields.DTEND) ?? (start && addDays(start, 1));
      if (start && fields.STATUS?.toUpperCase() !== 'CANCELLED') {
        events.push({
          start,
          end: end > start ? end : addDays(start, 1),
          summary: unescapeText(fields.SUMMARY ?? ''),
          description: unescapeText(fields.DESCRIPTION ?? ''),
        });
      }
      fields = null;
    } else if (nested === 0 && !(name in fields)) {
      fields[name] = value;
    }
  }
  return events;
}

/**
 * Lo que ocupa un canal desde hoy en adelante: [{ start, end, kind, url }], ordenado.
 * Airbnb distingue sus reservas ('reserved') de las fechas cerradas ('blocked'); Booking escribe lo
 * mismo para las dos, así que ahí todo cuenta como posible reserva.
 */
export function readChannelEvents(source, text, today) {
  const events = new Map();
  for (const { start, end, summary, description } of parseCalendar(text)) {
    if (end <= today) continue;
    const kind = source === 'Airbnb' && /not available|no disponible/i.test(summary) ? 'blocked' : 'reserved';
    const link = /https:\/\/\S+/.exec(description)?.[0] ?? '';
    const key = `${start}:${end}`;
    if (events.get(key)?.kind === 'reserved') continue;
    events.set(key, { start, end, kind, url: isChannelUrl(source, link) ? link : '' });
  }
  return [...events.values()].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

/**
 * Lo que hay que cerrar en `source`: las reservas cargadas de los demás canales y las que el otro
 * canal informa y todavía no se cargaron. Nunca las propias: si el canal las cancela, tienen que
 * poder liberarse. Tampoco los cierres de Airbnb, que pueden ser el eco de este mismo calendario.
 */
export function busyFor({ source, cabin_number: cabin }, guests, otherEvents, today) {
  const busy = new Map();
  const add = (start, end) => {
    if (start && end && end > start && end > today) busy.set(`${start}:${end}`, { start, end });
  };
  for (const guest of guests) {
    if (isCancelled(guest) || guest.source === source || toCabinNumber(guest.cabin_number) !== cabin) continue;
    add(toDateKey(guest.check_in_date), toDateKey(guest.check_out_date));
  }
  for (const event of otherEvents) if (event.kind === 'reserved') add(event.start, event.end);
  return [...busy.values()].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

/** Archivo iCal con las fechas ocupadas. Es público para quien tenga el enlace: no lleva ningún dato del huésped */
export function buildCalendar({ cabin_number: cabin }, busy, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const day = iso => iso.replaceAll('-', '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Encantos del Valle//Reservas//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...busy.flatMap(({ start, end }) => [
      'BEGIN:VEVENT',
      `UID:cabana-${cabin}-${day(start)}-${day(end)}@encantos-del-valle`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(start)}`,
      `DTEND;VALUE=DATE:${day(end)}`,
      'SUMMARY:No disponible',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
