import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { Guest, Payment } from '../../lib/api';
import { isActive, todayISO } from '../../lib/reservations';
import CancelSection from './CancelSection';
import PaymentsSection from './PaymentsSection';
import ReservationCard from './ReservationCard';
import { useCancelReservation } from './useCancelReservation';
import { useDeleteReservation } from './useDeleteReservation';

interface Props {
  guest: Guest;
  onClose: () => void;
  onEdit: (guest: Guest) => void;
  /** Con un cobro, el recibo es por ese cobro */
  onCreateReceipt: (guest: Guest, payment?: Payment) => void;
}

/** Ficha de una reserva: se abre al tocarla en el calendario o en el panel */
export default function ReservationDialog({ guest, onClose, onEdit, onCreateReceipt }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const deleteReservation = useDeleteReservation();
  const { cancel, reactivate } = useCancelReservation();

  const createReceipt = (g: Guest, payment?: Payment) => {
    onClose();
    onCreateReceipt(g, payment);
  };

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        // Tocar afuera (el fondo) cierra la ficha
        if (event.target === event.currentTarget) onClose();
      }}
      aria-label="Detalle de la reserva"
      className="w-[calc(100%-1.5rem)] max-w-md rounded-xl p-0 shadow-xl backdrop:bg-gray-900/50"
    >
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Reserva</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <ReservationCard
          guest={guest}
          today={todayISO()}
          onEdit={(g) => {
            onClose();
            onEdit(g);
          }}
          onDelete={(g) => void deleteReservation(g).then((deleted) => deleted && onClose())}
          onCreateReceipt={(g) => createReceipt(g)}
          onReactivate={(g) => {
            onClose();
            void reactivate(g);
          }}
        />
        {isActive(guest) && (
          <>
            <PaymentsSection guest={guest} onCreateReceipt={createReceipt} />
            <CancelSection
              guest={guest}
              onCancel={async (retained) => {
                await cancel(guest, retained);
                onClose();
              }}
            />
          </>
        )}
      </div>
    </dialog>
  );
}
