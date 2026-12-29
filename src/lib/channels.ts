import type { ChannelCalendar, ChannelEvent, ChannelSource, Guest } from './api';
import { isActive } from './reservations.ts';

/** Algo que figura en un canal y no coincide con lo cargado en la app */
export interface ChannelIssue {
  id: string;
  /**
   * - new: reserva del canal sin cargar
   * - dates: está cargada con otras fechas
   * - conflict: se pisa con una reserva de otro canal
   * - missing: está cargada pero el canal ya no la tiene
   */
  kind: 'new' | 'dates' | 'conflict' | 'missing';
  source: ChannelSource;
  cabin: number;
  start: string;
  end: string;
  /** Reserva cargada con la que no coincide */
  guest: Guest | null;
  /** El otro canal, si las dos reservas están sin cargar */
  otherSource: ChannelSource | null;
  event: ChannelEvent | null;
}

interface Span {
  start: string;
  end: string;
}

/** Las reservas a más de estos días pueden no estar todavía en el calendario del canal */
const HORIZON_DAYS = 300;

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
const spanOf = (guest: Guest): Span => ({ start: guest.check_in_date.slice(0, 10), end: guest.check_out_date.slice(0, 10) });

/** Entre `spans` hay uno, o varios seguidos, que ocupan justo las mismas noches que `span` */
function matches(span: Span, spans: Span[], today: string): boolean {
  // Una estadía en curso puede figurar en el canal sólo desde hoy
  const inside = spans.filter((other) => other.end <= span.end && (other.start >= span.start || span.start <= today));
  let reached = span.start;
  for (const other of inside.sort((a, b) => a.start.localeCompare(b.start))) {
    if (other.start <= reached && other.end > reached) reached = other.end;
  }
  return reached === span.end;
}

/** Eventos de Airbnb que Booking puede estar repitiendo: Booking no distingue sus reservas de las fechas cerradas */
const echoSources = (calendar: ChannelCalendar, calendars: ChannelCalendar[]): ChannelEvent[] =>
  calendar.source !== 'Booking'
    ? []
    : calendars
        .filter((other) => other.source === 'Airbnb' && other.cabin_number === calendar.cabin_number)
        .flatMap((other) => other.events.filter((event) => event.kind === 'reserved'));

const guestsOf = (guests: Guest[], cabin: number) => guests.filter((guest) => isActive(guest) && guest.cabin_number === cabin);

export function reviewChannels(calendars: ChannelCalendar[], guests: Guest[], today: string): ChannelIssue[] {
  const issues: ChannelIssue[] = [];
  const horizon = new Date(Date.parse(today) + HORIZON_DAYS * 864e5).toISOString().slice(0, 10);

  for (const calendar of calendars) {
    if (!calendar.connected || calendar.error) continue;
    const { source, cabin_number: cabin } = calendar;
    const own = guestsOf(guests, cabin);
    const echoes = echoSources(calendar, calendars);

    for (const event of calendar.events) {
      if (event.kind !== 'reserved' || event.ignored || event.end <= today) continue;
      const loaded = own.filter((guest) => overlaps(spanOf(guest), event));
      const repeated = echoes.filter((echo) => overlaps(echo, event));
      if (matches(event, [...loaded.map(spanOf), ...repeated], today)) continue;

      const other = loaded.find((guest) => guest.source !== '' && guest.source !== source);
      const base = { id: `${calendar.id}:${event.start}:${event.end}`, source, cabin, start: event.start, end: event.end, event };
      if (other) issues.push({ ...base, kind: 'conflict', guest: other, otherSource: null });
      else if (loaded.length > 0) issues.push({ ...base, kind: 'dates', guest: loaded[0], otherSource: null });
      else issues.push({ ...base, kind: repeated.length > 0 ? 'conflict' : 'new', guest: null, otherSource: repeated.length > 0 ? 'Airbnb' : null });
    }

    for (const guest of own) {
      const span = spanOf(guest);
      if (guest.source !== source || span.start <= today || span.start > horizon) continue;
      if (calendar.events.some((event) => overlaps(event, span))) continue;
      issues.push({ id: `missing:${guest.id}`, kind: 'missing', source, cabin, ...span, guest, otherSource: null, event: null });
    }
  }
  const first = (issue: ChannelIssue) => (issue.kind === 'conflict' ? 0 : 1);
  return issues.sort((a, b) => first(a) - first(b) || a.start.localeCompare(b.start) || a.cabin - b.cabin);
}

export interface ChannelBlock extends Span {
  id: string;
  source: ChannelSource;
  cabin: number;
  /** Reserva del canal que falta cargar; false si son fechas cerradas */
  reservation: boolean;
  /** La misma reserva cargada con otras fechas */
  guest: Guest | null;
}

/** Fechas ocupadas en un canal que no se ven en la app porque no corresponden a ninguna reserva cargada */
export function channelBlocks(calendars: ChannelCalendar[], guests: Guest[], today: string): ChannelBlock[] {
  const blocks: ChannelBlock[] = [];
  // Primero las reservas: un cierre con las mismas noches es el mismo aviso repetido en el otro canal
  const all = calendars
    .flatMap((calendar) => calendar.events.map((event) => ({ calendar, event, reservation: event.kind === 'reserved' && !event.ignored })))
    .sort((a, b) => Number(b.reservation) - Number(a.reservation) || a.calendar.id.localeCompare(b.calendar.id));
  for (const { calendar, event, reservation } of all) {
    const cabin = calendar.cabin_number;
    const loaded = guestsOf(guests, cabin).filter((guest) => overlaps(spanOf(guest), event));
    if (matches(event, [...loaded.map(spanOf), ...blocks.filter((block) => block.cabin === cabin)], today)) continue;
    const guest = loaded.find(({ source }) => source === '' || source === calendar.source) ?? null;
    blocks.push({ id: `${calendar.id}:${event.start}:${event.end}`, source: calendar.source, cabin, start: event.start, end: event.end, reservation, guest });
  }
  return blocks;
}
