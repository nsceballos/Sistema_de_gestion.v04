import { useCallback, useRef } from 'react';
import { guestsApi, type Guest } from '../../lib/api';
import { useData } from '../../lib/dataContext';
import { errorMessage } from '../../lib/format';
import { isActive } from '../../lib/reservations';
import { useToast } from '../../lib/toastContext';
import { formatDay } from './utils';

/** Elimina una reserva (con confirmación) y ofrece "Deshacer". Devuelve true si se eliminó */
export function useDeleteReservation(): (guest: Guest) => Promise<boolean> {
  const { remove, upsert, load } = useData().guests;
  const toast = useToast();
  const busy = useRef(false);

  return useCallback(
    async (guest) => {
      if (busy.current) return false;
      const name = guest.guest_name.trim();
      const what = `la reserva${name ? ` de ${name}` : ''} en la Cabaña ${guest.cabin_number}, del ${formatDay(guest.check_in_date)} al ${formatDay(guest.check_out_date)}`;
      const n = guest.payments.length;
      const paid = n === 0 ? '' : n === 1 ? ' También se elimina su cobro registrado.' : ` También se eliminan sus ${n} cobros registrados.`;
      const hint = isActive(guest) ? '\n\nSi el huésped canceló, conviene abrir la ficha y marcarla como cancelada.' : '';
      if (!window.confirm(`¿Eliminar ${what}?${paid}${hint}`)) return false;

      busy.current = true;
      try {
        const { row, payments } = await guestsApi.delete(guest.id);
        remove(guest.id);
        const undo = async () => {
          try {
            upsert(await guestsApi.restore(row, payments));
            toast('Reserva recuperada');
          } catch (err) {
            toast(errorMessage(err, 'No se pudo recuperar la reserva'), {
              kind: 'error',
              action: { label: 'Reintentar', onClick: () => void undo() },
            });
          }
        };
        toast(name ? `Reserva de ${name} eliminada` : 'Reserva eliminada', {
          action: { label: 'Deshacer', onClick: () => void undo() },
        });
        return true;
      } catch (err) {
        toast(errorMessage(err, 'Error al eliminar la reserva'), { kind: 'error' });
        void load();
        return false;
      } finally {
        busy.current = false;
      }
    },
    [remove, upsert, load, toast],
  );
}
