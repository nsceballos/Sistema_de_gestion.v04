import { addDays, format, isValid, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import type { Guest } from './api';
import { formatMoney } from './format.ts';
import { toWhatsAppPhone } from './phone.ts';
import { getReservationStatus, todayISO } from './reservations.ts';

export type MessageKind = 'confirmation' | 'tomorrow' | 'arrival' | 'stay' | 'checkout' | 'thanks';

export const MESSAGE_LABELS: Record<MessageKind, string> = {
  confirmation: 'confirmación de la reserva',
  tomorrow: 'recordatorio, llegan mañana',
  arrival: 'bienvenida, llegan hoy',
  stay: 'consulta durante la estadía',
  checkout: 'recordatorio de salida',
  thanks: 'agradecimiento',
};

const nextDay = (iso: string): string => format(addDays(parseISO(iso), 1), 'yyyy-MM-dd');

/** Qué mensaje corresponde mandar hoy según las fechas de la reserva */
export function messageKind(guest: Pick<Guest, 'check_in_date' | 'check_out_date'>, today = todayISO()): MessageKind {
  const status = getReservationStatus(guest, today);
  const tomorrow = nextDay(today);
  if (status === 'past') return 'thanks';
  if (status === 'upcoming') return guest.check_in_date.slice(0, 10) === tomorrow ? 'tomorrow' : 'confirmation';
  if (guest.check_in_date.slice(0, 10) === today) return 'arrival';
  const checkOut = guest.check_out_date.slice(0, 10);
  return checkOut === today || checkOut === tomorrow ? 'checkout' : 'stay';
}

const longDay = (iso: string): string => {
  const date = parseISO(iso.slice(0, 10));
  return isValid(date) ? format(date, "EEEE d 'de' MMMM", { locale: es }) : iso;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const RECEPTION = 'Al lado de la cabaña viven los encargados y ellos los van a estar recibiendo cuando lleguen.';

const PRACTICAL_INFO = `Check-in: a partir de las 14hs
Check-out: hasta las 11hs

Ubicación de Maps: https://maps.app.goo.gl/oUwTkRov6mbKoNZY9`;

export function buildMessage(guest: Guest, today = todayISO()): string {
  const name = (guest.guest_name || '').trim();
  const hello = name ? `Hola ${name}!` : 'Hola!';
  // El saldo se menciona sólo en reservas directas: en Booking y Airbnb puede cobrarlo la plataforma
  const balance =
    guest.source === 'Directo' && guest.balance_ars > 0
      ? `\nEl saldo a abonar es de $${formatMoney(guest.balance_ars, Number.isInteger(guest.balance_ars) ? 0 : 2)}.`
      : '';

  switch (messageKind(guest, today)) {
    case 'confirmation':
      return `${hello} Les confirmamos su reserva en la Cabaña ${guest.cabin_number}, del ${longDay(guest.check_in_date)} al ${longDay(guest.check_out_date)} (${plural(guest.num_nights, 'noche', 'noches')}, ${plural(guest.num_guests, 'persona', 'personas')}).${balance}

${PRACTICAL_INFO}`;
    case 'tomorrow':
      return `${hello} Los esperamos mañana para su reserva en la Cabaña ${guest.cabin_number}. Me pueden ir avisando antes de llegar para poder recibirlos.
${RECEPTION}${balance}

${PRACTICAL_INFO}`;
    case 'arrival':
      return `${hello} Los esperamos hoy para su reserva. Me pueden ir avisando antes de llegar para poder recibirlos.
${RECEPTION}${balance}

${PRACTICAL_INFO}`;
    case 'stay':
      return `${hello} Esperamos que estén disfrutando de la estadía. Cualquier cosa que necesiten, nos avisan por acá.`;
    case 'checkout': {
      const when = guest.check_out_date.slice(0, 10) === today ? 'hoy' : 'mañana';
      return `${hello} Esperamos que hayan disfrutado de la estadía. Les recordamos que el check-out es ${when} hasta las 11hs.`;
    }
    case 'thanks':
      return `${hello} Muchas gracias por elegirnos. Esperamos que hayan disfrutado de la estadía. Si tienen un minuto, nos ayuda mucho que nos dejen una reseña. ¡Los esperamos de nuevo!`;
  }
}

/** Enlace de WhatsApp con el mensaje que corresponde a la fecha; null si no hay un teléfono completo */
export function buildWhatsAppUrl(guest: Guest, today = todayISO()): string | null {
  const phone = toWhatsAppPhone(guest.phone_number);
  if (phone.status !== 'ok') return null;
  return `https://wa.me/${phone.number}?text=${encodeURIComponent(buildMessage(guest, today))}`;
}

export function openWhatsApp(guest: Guest): void {
  const url = buildWhatsAppUrl(guest);
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
}
