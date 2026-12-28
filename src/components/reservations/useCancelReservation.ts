import { useMemo, useRef } from 'react';
import { ApiError, guestsApi, type Guest } from '../../lib/api';
import { useData } from '../../lib/dataContext';
import { errorMessage } from '../../lib/format';
import { todayISO } from '../../lib/reservations';
import { useToast } from '../../lib/toastContext';

/** Cancelar una reserva (con "Deshacer") y volver a activarla */
export function useCancelReservation() {
  const { upsert, load } = useData().guests;
  const toast = useToast();
  const busy = useRef(false);

  return useMemo(() => {
    const reactivate = async (guest: Guest): Promise<void> => {
      if (busy.current) return;
      busy.current = true;
      try {
        let saved: Guest;
        try {
          saved = await guestsApi.reactivate(guest.id);
        } catch (err) {
          if (!(err instanceof ApiError) || err.code !== 'OVERLAP') throw err;
          if (!window.confirm(`${err.message}\n\n¿Reactivar de todos modos?`)) return;
          saved = await guestsApi.reactivate(guest.id, true);
        }
        upsert(saved);
        toast('Reserva reactivada');
      } catch (err) {
        toast(errorMessage(err, 'Error al reactivar la reserva'), { kind: 'error' });
        void load();
      } finally {
        busy.current = false;
      }
    };

    /** Lanza el error si no se pudo: lo muestra quien la llamó */
    const cancel = async (guest: Guest, retained: number): Promise<void> => {
      const saved = await guestsApi.cancel(guest.id, { retained_ars: retained, cancelled_at: todayISO() });
      upsert(saved);
      const name = guest.guest_name.trim();
      toast(name ? `Reserva de ${name} cancelada` : 'Reserva cancelada', {
        action: { label: 'Deshacer', onClick: () => void reactivate(saved) },
      });
    };

    return { cancel, reactivate };
  }, [upsert, load, toast]);
}
