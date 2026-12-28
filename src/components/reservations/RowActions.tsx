import { Edit2, MessageCircle, Receipt, RotateCcw, Trash2 } from 'lucide-react';
import type { Guest } from '../../lib/api';
import { toWhatsAppPhone } from '../../lib/phone';
import { isActive } from '../../lib/reservations';
import { MESSAGE_LABELS, messageKind, openWhatsApp } from '../../lib/whatsapp';

interface Props {
  guest: Guest;
  onEdit: (guest: Guest) => void;
  onDelete: (guest: Guest) => void;
  /** Abre la pantalla de recibos con esta reserva elegida */
  onCreateReceipt: (guest: Guest) => void;
  /** Vuelve a activar una reserva cancelada */
  onReactivate: (guest: Guest) => void;
  /** Botones más grandes para tocar con el dedo (tarjetas del celular) */
  large?: boolean;
}

const BASE =
  'inline-flex items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40';

/** Editar, eliminar, enviar WhatsApp y generar recibo: botones de sólo ícono. Si está cancelada, reactivar y eliminar */
export default function RowActions({ guest, onEdit, onDelete, onCreateReceipt, onReactivate, large = false }: Props) {
  const label = guest.guest_name?.trim() || `cabaña ${guest.cabin_number}`;
  const size = large ? 'h-10 w-10' : 'h-8 w-8';
  const icon = large ? 'h-5 w-5' : 'h-4 w-4';
  const active = isActive(guest);
  const phone = toWhatsAppPhone(guest.phone_number).status;
  const whatsAppTitle =
    phone === 'ok'
      ? `WhatsApp: ${MESSAGE_LABELS[messageKind(guest)]}`
      : phone === 'empty'
        ? 'Sin teléfono cargado'
        : 'Al teléfono le falta el código de área';

  return (
    <div className={`inline-flex items-center ${large ? 'gap-0.5' : ''}`}>
      {active ? (
        <button
          type="button"
          onClick={() => onEdit(guest)}
          title="Editar reserva"
          aria-label={`Editar reserva de ${label}`}
          className={`${BASE} ${size} text-indigo-600 hover:bg-black/5 hover:text-indigo-800`}
        >
          <Edit2 className={icon} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onReactivate(guest)}
          title="Reactivar reserva"
          aria-label={`Reactivar reserva de ${label}`}
          className={`${BASE} ${size} text-indigo-600 hover:bg-black/5 hover:text-indigo-800`}
        >
          <RotateCcw className={icon} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onDelete(guest)}
        title="Eliminar reserva"
        aria-label={`Eliminar reserva de ${label}`}
        className={`${BASE} ${size} text-red-600 hover:bg-black/5 hover:text-red-800`}
      >
        <Trash2 className={icon} aria-hidden="true" />
      </button>
      {active && (
        <>
          <button
            type="button"
            onClick={() => openWhatsApp(guest)}
            disabled={phone !== 'ok'}
            title={whatsAppTitle}
            aria-label={`Enviar WhatsApp a ${label}`}
            className={`${BASE} ${size} text-green-600 hover:bg-black/5 hover:text-green-800`}
          >
            <MessageCircle className={icon} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onCreateReceipt(guest)}
            title="Generar recibo"
            aria-label={`Generar recibo de ${label}`}
            className={`${BASE} ${size} text-slate-600 hover:bg-black/5 hover:text-slate-800`}
          >
            <Receipt className={icon} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
