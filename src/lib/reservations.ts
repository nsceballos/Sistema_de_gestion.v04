import { addDays, format, parseISO } from 'date-fns';
import type { Guest, ReservationSource } from './api';

export const CABINS = [1, 2] as const;

export const RESERVATION_SOURCES: Exclude<ReservationSource, ''>[] = ['Directo', 'Booking', 'Airbnb'];

export type ReservationStatus = 'past' | 'ongoing' | 'upcoming' | 'cancelled';

type WithDates = Pick<Guest, 'check_in_date' | 'check_out_date'> & Partial<Pick<Guest, 'cancelled_at'>>;

export const isActive = (guest: Partial<Pick<Guest, 'cancelled_at'>>): boolean => !guest.cancelled_at;

/** Fecha local de hoy en formato YYYY-MM-DD (mismo formato que check_in_date / check_out_date) */
export const todayISO = () => format(new Date(), 'yyyy-MM-dd');

/**
 * Estado de una reserva respecto de hoy. Compara strings YYYY-MM-DD para evitar
 * problemas de zona horaria. El día de salida todavía cuenta como "en curso".
 */
export function getReservationStatus(guest: WithDates, today: string = todayISO()): ReservationStatus {
  if (!isActive(guest)) return 'cancelled';
  if (guest.check_out_date.slice(0, 10) < today) return 'past';
  if (guest.check_in_date.slice(0, 10) <= today) return 'ongoing';
  return 'upcoming';
}

/** Etiqueta corta del estado; distingue los días de llegada y salida */
export function getStatusLabel(guest: WithDates, today: string = todayISO()): string {
  const status = getReservationStatus(guest, today);
  if (status === 'cancelled') return 'Cancelada';
  if (status === 'past') return 'Finalizada';
  if (status === 'upcoming') return 'Próxima';
  if (guest.check_in_date.slice(0, 10) === today) return 'Llega hoy';
  if (guest.check_out_date.slice(0, 10) === today) return 'Sale hoy';
  return 'En curso';
}

const checkInOf = (guest: Pick<Guest, 'check_in_date'>) => guest.check_in_date.slice(0, 10);
const checkOutOf = (guest: Pick<Guest, 'check_out_date'>) => guest.check_out_date.slice(0, 10);

/** Las que ya no requieren nada: van al final del listado y se muestran de a poco */
export const isPastOrCancelled = (status: ReservationStatus): boolean => status === 'past' || status === 'cancelled';

/** Orden del listado: primero en curso y próximas (la llegada más cercana arriba), después las finalizadas y canceladas (la más reciente arriba) */
export function sortForList(guests: Guest[], today: string = todayISO()): Guest[] {
  const isPast = (guest: Guest) => isPastOrCancelled(getReservationStatus(guest, today));
  const byCheckIn = (a: Guest, b: Guest) => checkInOf(a).localeCompare(checkInOf(b)) || a.cabin_number - b.cabin_number;
  return [
    ...guests.filter((guest) => !isPast(guest)).sort(byCheckIn),
    ...guests.filter(isPast).sort((a, b) => byCheckIn(b, a)),
  ];
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Busca por nombre, teléfono, comentarios o canal, sin distinguir tildes ni mayúsculas */
export function matchesSearch(guest: Guest, query: string): boolean {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const queryDigits = query.replace(/\D/g, '');
  if (queryDigits.length >= 3 && !/[a-z]/i.test(query)) {
    if ((guest.phone_number || '').replace(/\D/g, '').includes(queryDigits)) return true;
  }
  const text = plain(`${guest.guest_name} ${guest.phone_number} ${guest.comments} ${guest.source} cabaña ${guest.cabin_number}`);
  return words.every((word) => text.includes(word));
}

/** Reservas vigentes de una cabaña que ocupan alguna noche entre esas fechas. Salir el día que entra otro no es superposición */
export function findOverlaps(
  guests: Guest[],
  { cabin, checkIn, checkOut, excludeId }: { cabin: number; checkIn: string; checkOut: string; excludeId?: string },
): Guest[] {
  return guests.filter(
    (guest) =>
      guest.id !== excludeId &&
      isActive(guest) &&
      guest.cabin_number === cabin &&
      checkInOf(guest) < checkOut &&
      checkIn < checkOutOf(guest),
  );
}

/** Cabañas sin nadie la noche del `date` */
export function freeCabins(guests: Guest[], date: string): number[] {
  const checkOut = format(addDays(parseISO(date), 1), 'yyyy-MM-dd');
  return CABINS.filter((cabin) => findOverlaps(guests, { cabin, checkIn: date, checkOut }).length === 0);
}

export interface AgendaDay {
  date: string;
  arrivals: Guest[];
  departures: Guest[];
}

/** Llegadas y salidas desde hoy hasta dentro de `days` días; sólo los días con movimiento */
export function buildAgenda(all: Guest[], today: string = todayISO(), days = 7): AgendaDay[] {
  const guests = all.filter(isActive);
  const byCabin = (a: Guest, b: Guest) => a.cabin_number - b.cabin_number;
  return Array.from({ length: days + 1 }, (_, i) => format(addDays(parseISO(today), i), 'yyyy-MM-dd'))
    .map((date) => ({
      date,
      arrivals: guests.filter((guest) => checkInOf(guest) === date).sort(byCabin),
      departures: guests.filter((guest) => checkOutOf(guest) === date).sort(byCabin),
    }))
    .filter((day) => day.arrivals.length > 0 || day.departures.length > 0);
}

export interface CabinToday {
  cabin: number;
  /** Quienes duermen hoy en la cabaña (más de uno sólo si hay reservas superpuestas) */
  staying: Guest[];
  /** Quienes salen hoy */
  leaving: Guest[];
  /** Próxima llegada después de hoy */
  next: Guest | null;
}

export function cabinsToday(guests: Guest[], today: string = todayISO()): CabinToday[] {
  return CABINS.map((cabin) => {
    const own = guests.filter((guest) => guest.cabin_number === cabin && isActive(guest));
    return {
      cabin,
      staying: own.filter((guest) => checkInOf(guest) <= today && today < checkOutOf(guest)),
      leaving: own.filter((guest) => checkOutOf(guest) === today),
      next:
        own.filter((guest) => checkInOf(guest) > today).sort((a, b) => checkInOf(a).localeCompare(checkInOf(b)))[0] ?? null,
    };
  });
}

/** Reservas finalizadas con saldo sin registrar como cobrado, la más reciente arriba */
export function unsettledPast(guests: Guest[], today: string = todayISO()): Guest[] {
  return guests
    .filter((guest) => getReservationStatus(guest, today) === 'past' && guest.balance_ars > 0)
    .sort((a, b) => checkInOf(b).localeCompare(checkInOf(a)));
}
