import { useEffect, useState } from 'react';
import { Download, MessageCircle, X } from 'lucide-react';
import type { Guest } from '../../lib/api';
import { todayISO } from '../../lib/reservations';
import { generateReservationsPdf, type ReservationsPdf } from '../../lib/reservationsPdf';
import { downloadBlob, sharePdf } from '../../lib/share';
import { useToast } from '../../lib/toastContext';

interface Props {
  /** Las reservas a exportar, ya ordenadas */
  guests: Guest[];
  title: string;
  onClose: () => void;
}

/** PDF del listado, listo para compartir o descargar. Se genera antes del toque: Safari exige que compartir sea inmediato */
export default function ExportPanel({ guests, title, onClose }: Props) {
  const toast = useToast();
  const [pdf, setPdf] = useState<ReservationsPdf | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setPdf(null);
    setFailed(false);
    if (guests.length === 0) return;
    generateReservationsPdf(guests, title).then(
      (result) => current && setPdf(result),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [guests, title, attempt]);

  // Sin tildes ni espacios, para que WhatsApp lo muestre bien
  const fileName = `${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-')}-${todayISO()}.pdf`;

  const handleShare = async () => {
    if (!pdf) return;
    const outcome = await sharePdf(pdf.blob, fileName, title);
    if (outcome === 'downloaded') toast('PDF descargado: adjuntalo en WhatsApp', { kind: 'info' });
    if (outcome === 'blocked') toast('Tocá Compartir de nuevo', { kind: 'info' });
  };

  return (
    <section aria-label="Exportar reservas" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-sm text-green-800" role="status">
          <h3 className="text-base font-semibold text-green-900">{title} en PDF</h3>
          <p className="mt-0.5">
            {guests.length === 0
              ? 'No hay reservas para exportar con este filtro.'
              : failed
                ? 'No se pudo generar el PDF.'
                : pdf
                  ? `${guests.length} ${guests.length === 1 ? 'reserva' : 'reservas'} en ${pdf.pages === 1 ? 'una hoja' : `${pdf.pages} hojas`}. Incluye los comentarios; no lleva teléfonos ni montos.`
                  : 'Preparando el PDF…'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar"
          aria-label="Cerrar exportación"
          className="-mr-1 -mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-green-700 hover:bg-green-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {failed ? (
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="mt-3 rounded-md border border-gray-300 bg-white px-4 py-2.5 font-medium text-gray-700 hover:bg-gray-50"
        >
          Reintentar
        </button>
      ) : (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => void handleShare()}
            disabled={!pdf}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-green-600 px-4 py-2.5 font-medium text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
            Compartir por WhatsApp
          </button>
          <button
            type="button"
            onClick={() => pdf && downloadBlob(pdf.blob, fileName)}
            disabled={!pdf}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2.5 font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-5 w-5" aria-hidden="true" />
            Descargar PDF
          </button>
        </div>
      )}
    </section>
  );
}
