import type { Guest } from '../../lib/api';
import { isActive } from '../../lib/reservations';
import { formatArs } from './utils';

interface Props {
  guest: Guest;
  /** Abre la ficha para registrar el cobro; sin esto, sólo muestra el saldo */
  onCollect?: (guest: Guest) => void;
}

/** Saldo de una reserva: lo que falta cobrar, "Cobrada", o lo que quedó de una cancelada */
export default function BalanceCell({ guest, onCollect }: Props) {
  if (!isActive(guest)) {
    return guest.retained_ars > 0 ? (
      <>
        {formatArs(guest.retained_ars)}
        <span className="block text-xs text-gray-600">te quedó</span>
      </>
    ) : (
      <>—</>
    );
  }
  if (!(guest.balance_ars > 0)) return <span className="font-medium text-green-700">Cobrada</span>;
  return (
    <>
      <span className="font-semibold">{formatArs(guest.balance_ars)}</span>
      {onCollect && (
        <button
          type="button"
          onClick={() => onCollect(guest)}
          aria-label={`Registrar cobro de ${guest.guest_name.trim() || `cabaña ${guest.cabin_number}`}`}
          className="-my-1 ml-auto block rounded py-1 text-sm font-medium text-indigo-600 underline hover:text-indigo-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 max-md:ml-0"
        >
          Cobrar
        </button>
      )}
    </>
  );
}
