import { useEffect, useMemo, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import type { EventInput } from '@fullcalendar/core';
import esLocale from '@fullcalendar/core/locales/es';
import type { Guest } from '../lib/api';
import { channelBlocks } from '../lib/channels';
import { useData } from '../lib/dataContext';
import { getReservationStatus, isActive, todayISO } from '../lib/reservations';
import type { ReservationPrefill } from './reservations/ReservationForm';

interface Props {
  guests: Guest[];
  /** Se tocó una reserva */
  onSelect: (guest: Guest) => void;
  /** Se tocó un día (YYYY-MM-DD) para cargar una reserva nueva */
  onDayClick: (date: string) => void;
  /** Se tocó una reserva de Booking o Airbnb que falta cargar */
  onAdd: (prefill: ReservationPrefill) => void;
}

const NARROW_QUERY = '(max-width: 640px)';

/** true en pantallas angostas (celular): ahí la barra del calendario se simplifica para que entre */
function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(NARROW_QUERY);
    const onChange = () => setNarrow(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

export default function ReservationCalendar({ guests, onSelect, onDayClick, onAdd }: Props) {
  const narrow = useIsNarrow();
  const today = todayISO();
  const { items: calendars } = useData().calendars;
  const blocks = useMemo(() => channelBlocks(calendars, guests, today), [calendars, guests, today]);

  const events = useMemo<EventInput[]>(
    () => [
      ...guests.filter(isActive).map((guest) => {
        const name = guest.guest_name?.trim();
        const isCabin1 = guest.cabin_number === 1;
        return {
          id: guest.id,
          title: narrow
            ? `C${guest.cabin_number}${name ? ` ${name}` : ''}`
            : `Cabaña ${guest.cabin_number}${name ? ` · ${name}` : ''}`,
          start: guest.check_in_date.slice(0, 10),
          end: guest.check_out_date.slice(0, 10),
          allDay: true,
          backgroundColor: isCabin1 ? '#818cf8' : '#f87171',
          borderColor: isCabin1 ? '#6366f1' : '#ef4444',
          // Las reservas finalizadas se ven atenuadas
          classNames: getReservationStatus(guest, today) === 'past' ? ['opacity-60'] : [],
        };
      }),
      // Rayadas en gris: ocupadas en el canal, sin reserva cargada en la app
      ...blocks.map((block) => ({
        id: block.id,
        title: narrow
          ? `C${block.cabin} ${block.source}`
          : `Cabaña ${block.cabin} · ${block.source} (${block.guest ? 'otras fechas' : block.reservation ? 'sin cargar' : 'cerrada'})`,
        start: block.start,
        end: block.end,
        allDay: true,
        backgroundColor: '#ffffff',
        borderColor: '#6b7280',
        textColor: '#374151',
        classNames: ['channel-block'],
      })),
    ],
    [guests, blocks, today, narrow],
  );

  return (
    <div className="reservation-calendar">
      <p className="mb-3 text-sm text-gray-600">
        Tocá una reserva para verla, o un día libre para cargar una nueva.
        {blocks.length > 0 && ' En gris, las fechas ocupadas en Booking o Airbnb que acá no están cargadas igual.'}
      </p>
      <style>{`@media (max-width: 640px) { .reservation-calendar .fc-toolbar-title { font-size: 1.125rem; } }
.reservation-calendar .channel-block { border-style: dashed; background-image: repeating-linear-gradient(135deg, #e5e7eb 0 4px, #ffffff 4px 10px); }
.reservation-calendar .fc-event, .reservation-calendar .fc-daygrid-day { cursor: pointer; }`}</style>
      <FullCalendar
        plugins={[dayGridPlugin, interactionPlugin]}
        initialView="dayGridMonth"
        locale={esLocale}
        eventInteractive
        events={events}
        eventClick={({ event }) => {
          const guest = guests.find((g) => g.id === event.id);
          if (guest) onSelect(guest);
          const block = blocks.find((b) => b.id === event.id);
          if (block?.guest) onSelect(block.guest);
          else if (block?.reservation) onAdd({ checkIn: block.start, checkOut: block.end, cabin: block.cabin, source: block.source });
        }}
        dateClick={({ dateStr }) => onDayClick(dateStr.slice(0, 10))}
        headerToolbar={
          narrow
            ? { left: 'prev,next', center: 'title', right: 'today' }
            : { left: 'prev,next today', center: 'title', right: 'dayGridMonth,dayGridWeek' }
        }
        buttonText={{
          today: 'Hoy',
          month: 'Mes',
          week: 'Semana',
        }}
        height="auto"
        eventContent={(eventInfo) => (
          <div className="truncate px-1 font-semibold">{eventInfo.event.title}</div>
        )}
      />
    </div>
  );
}
