import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { formatMoney } from '../../lib/format';

/** "19 oct 2026" a partir de un YYYY-MM-DD (parseISO lo interpreta en hora local) */
export const formatDay = (iso: string): string => {
  const date = parseISO(iso);
  return isValid(date) ? format(date, 'dd MMM yyyy', { locale: es }) : iso;
};

/** Monto en ARS: sin decimales cuando es entero (ahorra ancho en la tabla) */
export const formatArs = (value: number): string => formatMoney(value, Number.isInteger(value) ? 0 : 2);

/** Noches entre dos fechas YYYY-MM-DD; null si faltan o la salida no es posterior a la entrada */
export function countNights(checkIn: string, checkOut: string): number | null {
  if (!checkIn || !checkOut) return null;
  const start = parseISO(checkIn);
  const end = parseISO(checkOut);
  if (!isValid(start) || !isValid(end)) return null;
  const nights = differenceInCalendarDays(end, start);
  return nights > 0 ? nights : null;
}
