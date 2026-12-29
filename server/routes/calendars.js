import crypto from 'node:crypto';
import { Router } from 'express';
import { SHEET_NAMES, appendRow, deleteRowById, getRows, getRowsOf, updateRowById } from '../sheets.js';
import { authenticateToken, getJwtSecret } from '../middleware/auth.js';
import { ChannelError, fetchChannelEvents } from '../channelFeed.js';
import { CALENDARS, buildCalendar, busyFor, isChannelUrl, normalizeChannelUrl, todayInArgentina } from '../ical.js';
import { isValidDateString } from '../validation.js';

// Hoja Calendarios: una fila por enlace (id 'Booking-1') y una por cada cierre que no es una
// reserva (id 'Booking-1:2027-01-03:2027-01-05', sin enlace).
const eventId = (calendar, event) => `${calendar.id}:${event.start}:${event.end}`;

const urlOf = (rows, calendar) => {
  const url = String(rows.find(row => row.id === calendar.id)?.url ?? '').trim();
  return isChannelUrl(calendar.source, url) ? url : '';
};

/**
 * Clave del enlace público de cada calendario. Sale de JWT_SECRET: no hace falta guardarla, pero si
 * se cambia ese secreto hay que volver a pegar los enlaces en Booking y Airbnb.
 */
const exportKey = id => crypto.createHmac('sha256', getJwtSecret()).update(`ical:${id}`).digest('hex').slice(0, 40);
const exportPath = id => `/api/ical/${id.toLowerCase()}-${exportKey(id)}.ics`;

async function describe(calendar, rows, options) {
  const url = urlOf(rows, calendar);
  const base = { ...calendar, export_path: exportPath(calendar.id), connected: url !== '', error: '', events: [] };
  if (!url) return base;
  try {
    const events = await fetchChannelEvents(calendar.source, url, options);
    const ignored = new Set(rows.map(row => row.id));
    return { ...base, events: events.map(event => ({ ...event, ignored: ignored.has(eventId(calendar, event)) })) };
  } catch (err) {
    if (!(err instanceof ChannelError)) throw err;
    return { ...base, error: err.message };
  }
}

const route = (failure, handler) => async (req, res) => {
  try {
    return await handler(req, res);
  } catch (error) {
    console.error(`${failure}:`, error);
    return res.status(500).json({ message: failure });
  }
};

export const calendarsRouter = Router();
calendarsRouter.use(authenticateToken);

calendarsRouter.param('id', (req, res, next, id) => {
  req.calendar = CALENDARS.find(calendar => calendar.id === id);
  return req.calendar ? next() : res.status(404).json({ message: 'Calendario desconocido' });
});

// GET /api/calendars — los cuatro calendarios, con lo que ocupa cada canal. El enlace guardado no se devuelve
calendarsRouter.get('/', route('Error al cargar los calendarios', async (req, res) => {
  const rows = await getRows(SHEET_NAMES.CALENDARS);
  return res.json(await Promise.all(CALENDARS.map(calendar => describe(calendar, rows))));
}));

// PUT /api/calendars/:id { url } — se guarda sólo si el canal responde con un calendario
calendarsRouter.put('/:id', route('Error al guardar el calendario', async (req, res) => {
  const { calendar } = req;
  const { value: url, error } = normalizeChannelUrl(calendar.source, req.body?.url);
  if (error) return res.status(400).json({ message: error });

  const rows = await getRows(SHEET_NAMES.CALENDARS);
  const repeated = CALENDARS.find(other => other.id !== calendar.id && urlOf(rows, other) === url);
  if (repeated) {
    return res.status(400).json({ message: `Ese enlace ya está cargado en la Cabaña ${repeated.cabin_number}. Cada cabaña tiene el suyo.` });
  }

  const data = { url, updated_at: new Date().toISOString() };
  const saved = await describe(calendar, [...rows.filter(row => row.id !== calendar.id), { id: calendar.id, ...data }], { fresh: true });
  if (saved.error) return res.status(400).json({ message: saved.error });
  if (!(await updateRowById(SHEET_NAMES.CALENDARS, calendar.id, data))) {
    await appendRow(SHEET_NAMES.CALENDARS, { id: calendar.id, ...data });
  }
  return res.json(saved);
}));

// DELETE /api/calendars/:id — desconectar
calendarsRouter.delete('/:id', route('Error al desconectar el calendario', async (req, res) => {
  await deleteRowById(SHEET_NAMES.CALENDARS, req.calendar.id);
  return res.json(await describe(req.calendar, []));
}));

// PUT /api/calendars/:id/ignored { start, end, ignored } — "No es una reserva"
calendarsRouter.put('/:id/ignored', route('Error al guardar el cambio', async (req, res) => {
  const { start, end, ignored } = req.body ?? {};
  if (!isValidDateString(start) || !isValidDateString(end) || typeof ignored !== 'boolean') {
    return res.status(400).json({ message: 'Las fechas no son válidas' });
  }
  const id = eventId(req.calendar, { start, end });
  if (!ignored) {
    await deleteRowById(SHEET_NAMES.CALENDARS, id);
  } else if (!(await getRows(SHEET_NAMES.CALENDARS)).some(row => row.id === id)) {
    await appendRow(SHEET_NAMES.CALENDARS, { id, url: '', updated_at: new Date().toISOString() });
  }
  return res.json({ start, end, ignored });
}));

export const icalRouter = Router();

// GET /api/ical/booking-1-<clave>.ics — lo leen Booking y Airbnb, sin sesión. Sólo fechas ocupadas
icalRouter.get('/:file', route('No se pudo generar el calendario', async (req, res) => {
  const given = Buffer.from(`/api/ical/${req.params.file}`);
  const calendar = CALENDARS.find(({ id }) => {
    const expected = Buffer.from(exportPath(id));
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  });
  if (!calendar) return res.status(404).json({ message: 'Calendario no encontrado' });

  const [guests, rows] = await getRowsOf([SHEET_NAMES.GUESTS, SHEET_NAMES.CALENDARS]);
  const other = CALENDARS.find(c => c.cabin_number === calendar.cabin_number && c.source !== calendar.source);
  const otherUrl = urlOf(rows, other);
  let otherEvents = [];
  try {
    if (otherUrl) otherEvents = await fetchChannelEvents(other.source, otherUrl);
  } catch (err) {
    if (!(err instanceof ChannelError)) throw err;
    // Sin saber qué ocupa el otro canal, un calendario incompleto liberaría fechas vendidas:
    // con un error, el que pregunta se queda con lo último que leyó
    return res.status(503).json({ message: 'Calendario no disponible por el momento' });
  }
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' });
  return res.send(buildCalendar(calendar, busyFor(calendar, guests, otherEvents, todayInArgentina())));
}));
