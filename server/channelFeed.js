// Pide a Booking y Airbnb sus calendarios.
import { isChannelUrl, readChannelEvents, todayInArgentina } from './ical.js';

const TIMEOUT_MS = 7000;
const MAX_REDIRECTS = 3;
const MAX_LENGTH = 2_000_000;
/** Booking limita la cantidad de pedidos: abrir la app varias veces seguidas no vuelve a preguntar */
const CACHE_MS = 2 * 60 * 1000;
const cache = new Map();

/** Error con un mensaje para mostrar al usuario */
export class ChannelError extends Error {}

async function download(source, url) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let target = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(target, {
      redirect: 'manual',
      signal,
      headers: { Accept: 'text/calendar, */*', 'User-Agent': 'Mozilla/5.0 (compatible; calendar-sync/1.0)' },
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      target = new URL(location, target).href;
      if (!isChannelUrl(source, target)) break;
      continue;
    }
    if ([401, 403, 404, 410].includes(res.status)) {
      throw new ChannelError(`${source} no reconoce el enlace. Copialo de nuevo desde ${source}.`);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_LENGTH) throw new Error('Calendario demasiado grande');
    return text;
  }
  throw new ChannelError(`El enlace de ${source} no lleva a un calendario. Copialo de nuevo desde ${source}.`);
}

/** Eventos del canal desde hoy. Lanza ChannelError si no se pudo leer */
export async function fetchChannelEvents(source, url, { fresh = false } = {}) {
  const today = todayInArgentina();
  const cached = cache.get(url);
  if (!fresh && cached && cached.today === today && Date.now() - cached.at < CACHE_MS) return cached.events;

  let text;
  try {
    text = await download(source, url);
  } catch (err) {
    if (err instanceof ChannelError) throw err;
    // Sin el enlace en el registro: es privado
    console.error(`No se pudo leer un calendario de ${source}:`, err.name, err.message);
    throw new ChannelError(`${source} no respondió. Probá de nuevo en unos minutos.`);
  }
  let events;
  try {
    events = readChannelEvents(source, text, today);
  } catch {
    throw new ChannelError(`El enlace de ${source} no lleva a un calendario. Copialo de nuevo desde ${source}.`);
  }
  cache.set(url, { at: Date.now(), today, events });
  return events;
}
