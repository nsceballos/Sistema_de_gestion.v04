import { useState } from 'react';
import { guestsApi, type Guest } from '../lib/api';
import { useData } from '../lib/dataContext';
import { errorMessage } from '../lib/format';
import { unsettledPast } from '../lib/reservations';
import { useToast } from '../lib/toastContext';
import { formatArs, formatDay } from './reservations/utils';

interface Props {
  guests: Guest[];
  today: string;
  onOpen: (guest: Guest) => void;
}

/** Reservas que ya terminaron y todavía figuran con saldo: se marcan una por una o todas juntas */
export default function UnsettledNotice({ guests, today, onOpen }: Props) {
  const { upsert, load } = useData().guests;
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const pending = unsettledPast(guests, today);
  if (pending.length === 0) return null;

  const total = pending.reduce((sum, guest) => sum + guest.balance_ars, 0);
  const one = pending.length === 1;

  const undo = async (paymentIds: string[]) => {
    try {
      (await guestsApi.undoSettle(paymentIds)).guests.forEach(upsert);
      toast('Cobros deshechos');
    } catch (err) {
      toast(errorMessage(err, 'No se pudieron deshacer los cobros'), {
        kind: 'error',
        action: { label: 'Reintentar', onClick: () => void undo(paymentIds) },
      });
    }
  };

  const settleAll = async () => {
    const what = one ? 'la reserva finalizada' : `las ${pending.length} reservas finalizadas`;
    if (!window.confirm(`¿Marcar como cobrado el saldo de ${what}, por $${formatArs(total)} en total?\n\nSe registra con la fecha de entrada de cada reserva.`)) return;
    setSaving(true);
    try {
      const { guests: settled, payment_ids: ids } = await guestsApi.settle(pending.map((guest) => guest.id));
      settled.forEach(upsert);
      toast(settled.length === 1 ? '1 reserva marcada como cobrada' : `${settled.length} reservas marcadas como cobradas`, {
        action: { label: 'Deshacer', onClick: () => void undo(ids) },
      });
    } catch (err) {
      toast(errorMessage(err, 'Error al registrar los cobros'), { kind: 'error' });
      void load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-gray-800 sm:p-6">
      <h2 className="text-base font-semibold text-gray-900">Saldos por confirmar</h2>
      <p className="mt-1">
        {one ? 'Hay 1 reserva finalizada' : `Hay ${pending.length} reservas finalizadas`} con saldo sin registrar como cobrado:{' '}
        <span className="font-semibold tabular-nums">${formatArs(total)}</span>.
      </p>
      <div className="mt-3 flex flex-wrap items-start gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => void settleAll()}
          disabled={saving}
          className="rounded-md bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {saving ? 'Guardando...' : one ? 'Ya la cobré' : 'Ya las cobré todas'}
        </button>
        <details className="min-w-0 grow">
          <summary className="w-fit cursor-pointer rounded py-2 font-medium text-indigo-700">Ver una por una</summary>
          <ul className="mt-1 divide-y divide-amber-200">
            {pending.map((guest) => (
              <li key={guest.id}>
                <button
                  type="button"
                  onClick={() => onOpen(guest)}
                  className="flex w-full items-center justify-between gap-3 py-2 text-left hover:bg-amber-100"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{guest.guest_name.trim() || 'Sin nombre'}</span>
                    <span className="block text-xs text-gray-700">
                      Cabaña {guest.cabin_number} · {formatDay(guest.check_in_date)}{guest.source ? ` · ${guest.source}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">${formatArs(guest.balance_ars)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}
