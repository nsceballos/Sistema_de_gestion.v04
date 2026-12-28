import type { ComponentProps } from 'react';
import type { Guest } from '../../lib/api';
import ReservationCard from './ReservationCard';

type Props = Omit<ComponentProps<typeof ReservationCard>, 'guest'> & { guests: Guest[] };

/** Listado para celular (debajo de md): una tarjeta por reserva */
export default function ReservationCards({ guests, ...card }: Props) {
  return (
    <ul className="space-y-3 md:hidden">
      {guests.map((guest) => (
        <li key={guest.id}>
          <ReservationCard guest={guest} {...card} />
        </li>
      ))}
    </ul>
  );
}
