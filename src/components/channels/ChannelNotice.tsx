import { useMemo, useState } from 'react';
import { calendarsApi, type Guest } from '../../lib/api';
import { reviewChannels, type ChannelIssue } from '../../lib/channels';
import { useData } from '../../lib/dataContext';
import { errorMessage } from '../../lib/format';
import { useToast } from '../../lib/toastContext';
import LoadError from '../LoadError';
import type { ReservationPrefill } from '../reservations/ReservationForm';
import { countNights, formatDay } from '../reservations/utils';

interface Props {
  guests: Guest[];
  today: string;
  onOpen: (guest: Guest) => void;
  onAdd: (prefill: ReservationPrefill) => void;
}

const range = (start: string, end: string) => `${formatDay(start)} al ${formatDay(end)}`;
const nameOf = (guest: Guest) => guest.guest_name.trim() || 'Sin nombre';
const datesOf = (guest: Guest) => range(guest.check_in_date.slice(0, 10), guest.check_out_date.slice(0, 10));

const TITLES: Record<ChannelIssue['kind'], string> = {
  new: 'Reserva sin cargar',
  dates: 'Las fechas no coinciden',
  conflict: 'Posible reserva doble',
  missing: 'Ya no figura en el canal',
};

function describe({ kind, source, start, end, guest, otherSource }: ChannelIssue): string {
  const nights = countNights(start, end);
  if (kind === 'new') return `Del ${range(start, end)} · ${nights} ${nights === 1 ? 'noche' : 'noches'}`;
  if (!guest) return `En ${source}, del ${range(start, end)}. Se pisa con otra reserva de ${otherSource}, también sin cargar.`;
  if (kind === 'missing') return `${nameOf(guest)}, del ${datesOf(guest)}, no aparece en ${source}. ¿Se canceló?`;
  const here = `${nameOf(guest)}${kind === 'conflict' ? ` (${guest.source})` : ''}, del ${datesOf(guest)}`;
  return `En ${source}, del ${range(start, end)}. Acá, ${here}.`;
}

/** Lo que figura en Booking y Airbnb y no coincide con las reservas cargadas. No aparece si está todo al día */
export default function ChannelNotice({ guests, today, onOpen, onAdd }: Props) {
  const { items: calendars, error, load, upsert } = useData().calendars;
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const issues = useMemo(() => reviewChannels(calendars, guests, today), [calendars, guests, today]);
  const failed = calendars.filter((calendar) => calendar.error);

  const setIgnored = async (issue: ChannelIssue, ignored: boolean) => {
    const calendar = calendars.find(({ source, cabin_number }) => source === issue.source && cabin_number === issue.cabin);
    if (!calendar) return;
    setSaving(true);
    try {
      await calendarsApi.setIgnored(calendar.id, issue, ignored);
      upsert({
        ...calendar,
        events: calendar.events.map((event) =>
          event.start === issue.start && event.end === issue.end ? { ...event, ignored } : event,
        ),
      });
      if (ignored) {
        toast('No se vuelve a avisar por esas fechas', { action: { label: 'Deshacer', onClick: () => void setIgnored(issue, false) } });
      } else toast('Aviso recuperado');
    } catch (err) {
      toast(errorMessage(err, 'No se pudo guardar el cambio'), { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (error) return <LoadError message={error} onRetry={() => void load()} />;
  if (issues.length === 0 && failed.length === 0) return null;

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-gray-800 sm:p-6">
      <h2 className="text-base font-semibold text-gray-900">Novedades de Booking y Airbnb</h2>
      {failed.map((calendar) => (
        <p key={calendar.id} role="alert" className="mt-2 text-red-700">
          <span className="font-semibold">{calendar.source} · Cabaña {calendar.cabin_number}:</span> {calendar.error}
        </p>
      ))}
      <ul className="mt-1 divide-y divide-amber-200">
        {issues.map((issue) => {
          const { guest, event } = issue;
          return (
            <li key={issue.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <p className={`font-semibold ${issue.kind === 'conflict' ? 'text-red-700' : 'text-gray-900'}`}>
                  {issue.source} · Cabaña {issue.cabin}: {TITLES[issue.kind].toLowerCase()}
                </p>
                <p className="mt-0.5 break-words">
                  {describe(issue)}
                  {event?.url && (
                    <>
                      {' '}
                      <a href={event.url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap font-medium text-indigo-700 underline">
                        Ver en {issue.source}
                      </a>
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {guest ? (
                  <button
                    type="button"
                    onClick={() => onOpen(guest)}
                    className="rounded-md border border-gray-300 bg-white px-3 py-2 font-medium text-gray-700 hover:bg-gray-50"
                  >
                    Ver reserva
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAdd({ checkIn: issue.start, checkOut: issue.end, cabin: issue.cabin, source: issue.source })}
                    className="rounded-md bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700"
                  >
                    Cargar
                  </button>
                )}
                {/* Booking escribe igual una reserva y una fecha cerrada a mano */}
                {event && issue.source === 'Booking' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void setIgnored(issue, true)}
                    className="rounded px-2 py-2 text-gray-700 underline hover:text-gray-900 disabled:opacity-50"
                  >
                    No es una reserva
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
