import { useEffect, useRef, useState } from 'react';
import type { Guest } from '../../lib/api';
import { errorMessage } from '../../lib/format';
import MoneyInput from '../MoneyInput';
import { formatArs } from './utils';

interface Props {
  guest: Guest;
  onCancel: (retained: number) => Promise<void>;
}

/** Cancelar una reserva: libera las fechas y pregunta qué pasó con lo que ya se había cobrado */
export default function CancelSection({ guest, onCancel }: Props) {
  const [open, setOpen] = useState(false);
  const [retained, setRetained] = useState(String(guest.paid_ars));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);

  // En el celular el panel se abre por debajo de lo que se ve
  useEffect(() => {
    if (open) panel.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setRetained(String(guest.paid_ars));
          setError(null);
          setOpen(true);
        }}
        className="mt-3 rounded py-2 text-sm font-medium text-red-700 underline hover:text-red-900"
      >
        El huésped canceló la reserva
      </button>
    );
  }

  const confirm = async () => {
    const value = guest.paid_ars > 0 ? Number(retained) : 0;
    if (value > guest.paid_ars) {
      setError(`Se cobraron $${formatArs(guest.paid_ars)}: no te puede quedar más que eso.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCancel(value);
    } catch (err) {
      setError(errorMessage(err, 'Error al cancelar la reserva'));
      setSaving(false);
    }
  };

  return (
    <section ref={panel} className="mt-4 scroll-mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-gray-800">
      <p className="font-semibold">Cancelar la reserva</p>
      <p className="mt-1">Las fechas quedan libres y la reserva sigue en el listado como cancelada.</p>
      {guest.paid_ars > 0 && (
        <div className="mt-3">
          <label htmlFor="cancel-retained" className="block font-medium">
            De los ${formatArs(guest.paid_ars)} cobrados, ¿cuánto te queda? (ARS)
          </label>
          <MoneyInput
            id="cancel-retained"
            value={retained}
            onChange={setRetained}
            className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
          />
          <button type="button" onClick={() => setRetained('0')} className="mt-1 py-1 font-medium text-indigo-700 underline">
            Devolví todo
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-gray-300 bg-white px-3 py-2 hover:bg-gray-50">
          Volver
        </button>
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={saving}
          className="rounded-md bg-red-700 px-3 py-2 text-white hover:bg-red-800 disabled:opacity-50"
        >
          {saving ? 'Guardando...' : 'Cancelar la reserva'}
        </button>
      </div>
    </section>
  );
}
