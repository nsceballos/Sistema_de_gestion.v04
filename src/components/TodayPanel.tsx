import { useMemo } from 'react';
import { addDays, differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { LogIn, LogOut, MessageCircle, Receipt } from 'lucide-react';
import type { Guest } from '../lib/api';
import { toWhatsAppPhone } from '../lib/phone';
import { buildAgenda, cabinsToday } from '../lib/reservations';
import { MESSAGE_LABELS, messageKind, openWhatsApp } from '../lib/whatsapp';
import { SourceBadge } from './reservations/badges';
import Comments from './reservations/Comments';
import { formatArs } from './reservations/utils';

const AGENDA_DAYS = 7;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const shortDay = (iso: string): string => {
  const date = parseISO(iso.slice(0, 10));
  return isValid(date) ? format(date, 'EEE d MMM', { locale: es }) : iso;
};

const nameOf = (guest: Guest): string => guest.guest_name.trim() || 'Sin nombre';

const ACTION =
  'inline-flex h-10 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 text-sm font-medium sm:px-3 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40';

interface MovementProps {
  guest: Guest;
  type: 'arrival' | 'departure';
  onOpen: (guest: Guest) => void;
  onCreateReceipt: (guest: Guest) => void;
}

function Movement({ guest, type, onOpen, onCreateReceipt }: MovementProps) {
  const arrival = type === 'arrival';
  const Icon = arrival ? LogIn : LogOut;
  const phone = toWhatsAppPhone(guest.phone_number).status;
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
      <button
        type="button"
        onClick={() => onOpen(guest)}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-md text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <span
          className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
            arrival ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-800'
          }`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm text-gray-600">
              {arrival ? 'Llega' : 'Sale'} · Cabaña {guest.cabin_number}
            </span>
            <SourceBadge source={guest.source} />
          </span>
          <span className="block truncate font-semibold text-gray-900">{nameOf(guest)}</span>
          <span className="block text-sm text-gray-600">
            {arrival
              ? `${plural(guest.num_nights, 'noche', 'noches')} · ${plural(guest.num_guests, 'persona', 'personas')}`
              : `Entró el ${shortDay(guest.check_in_date)}`}
          </span>
          {arrival && <Comments text={guest.comments} className="mt-1" />}
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {guest.balance_ars > 0 ? (
          <button
            type="button"
            onClick={() => onOpen(guest)}
            aria-label={`Registrar cobro de ${nameOf(guest)}: $${formatArs(guest.balance_ars)}`}
            className="mr-auto rounded text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:mr-2 sm:text-right"
          >
            <span className="block text-xs text-gray-600">Saldo a cobrar</span>
            <span className="font-semibold tabular-nums text-indigo-700 underline">${formatArs(guest.balance_ars)}</span>
          </button>
        ) : (
          <p className="mr-auto text-sm font-medium text-green-700 sm:mr-2">Cobrada</p>
        )}
        <button
          type="button"
          onClick={() => openWhatsApp(guest)}
          disabled={phone !== 'ok'}
          title={
            phone === 'ok'
              ? `Mensaje: ${MESSAGE_LABELS[messageKind(guest)]}`
              : phone === 'empty'
                ? 'Sin teléfono cargado'
                : 'Al teléfono le falta el código de área'
          }
          aria-label={`Enviar WhatsApp a ${nameOf(guest)}`}
          className={`${ACTION} text-green-700`}
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          WhatsApp
        </button>
        <button
          type="button"
          onClick={() => onCreateReceipt(guest)}
          aria-label={`Generar recibo de ${nameOf(guest)}`}
          className={`${ACTION} text-gray-700`}
        >
          <Receipt className="h-4 w-4" aria-hidden="true" />
          Recibo
        </button>
      </div>
    </li>
  );
}

interface Props {
  guests: Guest[];
  today: string;
  onOpen: (guest: Guest) => void;
  onCreateReceipt: (guest: Guest) => void;
}

/** Qué pasa hoy en cada cabaña y quién llega o sale en los próximos días */
export default function TodayPanel({ guests, today, onOpen, onCreateReceipt }: Props) {
  const cabins = useMemo(() => cabinsToday(guests, today), [guests, today]);
  const agenda = useMemo(() => buildAgenda(guests, today, AGENDA_DAYS), [guests, today]);
  const tomorrow = format(addDays(parseISO(today), 1), 'yyyy-MM-dd');

  const dayTitle = (date: string) =>
    date === today ? 'Hoy' : date === tomorrow ? 'Mañana' : format(parseISO(date), "EEEE d 'de' MMMM", { locale: es });

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm sm:p-6" aria-labelledby="today-title">
      <h2 id="today-title" className="text-lg font-semibold text-gray-900">
        Hoy, {format(parseISO(today), "EEEE d 'de' MMMM", { locale: es })}
      </h2>

      <div className="mt-4 grid grid-cols-2 gap-3">
        {cabins.map(({ cabin, staying, leaving, next }) => {
          const days = next ? differenceInCalendarDays(parseISO(next.check_in_date.slice(0, 10)), parseISO(today)) : 0;
          const occupied = staying.length > 0;
          return (
            <div
              key={cabin}
              className={`min-w-0 rounded-lg border p-3 ${occupied ? 'border-green-300 bg-green-50' : 'border-gray-200 bg-white'}`}
            >
              <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                <span className="font-semibold text-gray-900">Cabaña {cabin}</span>
                <span className={occupied ? 'font-medium text-green-800' : 'text-gray-600'}>
                  {occupied ? 'Ocupada' : leaving.length > 0 ? 'Se libera hoy' : 'Libre'}
                </span>
              </p>
              {staying.map((guest) => (
                <button
                  key={guest.id}
                  type="button"
                  onClick={() => onOpen(guest)}
                  className="mt-1 block w-full rounded text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <span className="block truncate font-medium text-gray-900">{nameOf(guest)}</span>
                  <span className="block text-gray-700">hasta el {shortDay(guest.check_out_date)}</span>
                </button>
              ))}
              <p className="mt-1 text-xs text-gray-600">
                {next
                  ? `Próxima llegada: ${shortDay(next.check_in_date)} (${days === 1 ? 'mañana' : `en ${days} días`})`
                  : 'Sin próximas reservas'}
              </p>
            </div>
          );
        })}
      </div>

      <h3 className="mt-6 text-sm font-semibold text-gray-900">Llegadas y salidas de los próximos {AGENDA_DAYS} días</h3>
      {agenda.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">No hay movimientos en estos días.</p>
      ) : (
        agenda.map(({ date, arrivals, departures }) => (
          <div key={date} className="mt-4">
            <h4
              className={`border-b pb-1 text-sm font-medium first-letter:uppercase ${
                date === today ? 'border-indigo-200 text-indigo-700' : 'border-gray-200 text-gray-600'
              }`}
            >
              {dayTitle(date)}
            </h4>
            <ul className="divide-y divide-gray-100">
              {departures.map((guest) => (
                <Movement key={`out-${guest.id}`} guest={guest} type="departure" onOpen={onOpen} onCreateReceipt={onCreateReceipt} />
              ))}
              {arrivals.map((guest) => (
                <Movement key={`in-${guest.id}`} guest={guest} type="arrival" onOpen={onOpen} onCreateReceipt={onCreateReceipt} />
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
