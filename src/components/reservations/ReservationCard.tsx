import type { Guest } from '../../lib/api';
import { getReservationStatus, getStatusLabel } from '../../lib/reservations';
import { SourceBadge, StatusPill } from './badges';
import BalanceCell from './BalanceCell';
import Comments from './Comments';
import RowActions from './RowActions';
import { STATUS_STYLES } from './statusStyles';
import { formatArs, formatDay } from './utils';

interface Props {
  guest: Guest;
  /** Fecha de hoy (YYYY-MM-DD) con la que se calcula el estado de la reserva */
  today: string;
  onEdit: (guest: Guest) => void;
  onDelete: (guest: Guest) => void;
  onCreateReceipt: (guest: Guest) => void;
  onReactivate: (guest: Guest) => void;
  /** Abre la ficha para registrar un cobro */
  onCollect?: (guest: Guest) => void;
}

/** Tarjeta de una reserva, con los mismos colores que la tabla */
export default function ReservationCard({ guest, today, onEdit, onDelete, onCreateReceipt, onReactivate, onCollect }: Props) {
  const status = getReservationStatus(guest, today);
  const style = STATUS_STYLES[status];
  const name = guest.guest_name?.trim();
  const phone = guest.phone_number?.trim();

  return (
    <div className={`rounded-lg border border-gray-200 p-3 ${style.surface} ${style.cardAccent}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">Cabaña {guest.cabin_number}</span>
            <StatusPill status={status} label={getStatusLabel(guest, today)} />
            <SourceBadge source={guest.source} muted={status === 'past'} />
          </div>
          <p className="mt-1 truncate text-sm">{name || '—'}</p>
          {phone && <p className={`text-xs ${style.subtext}`}>{phone}</p>}
        </div>
        <div className="-mr-1 -mt-1 shrink-0">
          <RowActions guest={guest} onEdit={onEdit} onDelete={onDelete} onCreateReceipt={onCreateReceipt} onReactivate={onReactivate} large />
        </div>
      </div>

      <p className="mt-2 text-sm">
        {formatDay(guest.check_in_date)} → {formatDay(guest.check_out_date)}
        <span className={`text-xs ${style.subtext}`}>
          {' '}
          · {guest.num_nights} {guest.num_nights === 1 ? 'noche' : 'noches'} · {guest.num_guests}{' '}
          {guest.num_guests === 1 ? 'huésped' : 'huéspedes'}
        </span>
      </p>
      <Comments text={guest.comments} />

      <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-black/5 pt-2 text-sm">
        <div>
          <dt className={`text-xs ${style.subtext}`}>Total (ARS)</dt>
          <dd className="tabular-nums">{formatArs(guest.total_amount_ars)}</dd>
        </div>
        <div>
          <dt className={`text-xs ${style.subtext}`}>Seña (ARS)</dt>
          <dd className="tabular-nums">{formatArs(guest.deposit_ars)}</dd>
        </div>
        <div>
          <dt className={`text-xs ${style.subtext}`}>Saldo (ARS)</dt>
          <dd className="tabular-nums"><BalanceCell guest={guest} onCollect={onCollect} /></dd>
        </div>
      </dl>
    </div>
  );
}
