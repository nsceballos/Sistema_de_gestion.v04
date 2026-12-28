import { useState, type FormEvent } from 'react';
import { commissionsApi, type Commission } from '../../lib/api';
import { useData } from '../../lib/dataContext';
import { errorMessage } from '../../lib/format';
import { useToast } from '../../lib/toastContext';
import MoneyInput from '../MoneyInput';

/** Porcentaje que cobra Booking. En los demás canales el monto cargado ya es el final */
export default function CommissionSettings() {
  const { items } = useData().commissions;
  return <>{items.map((commission) => <ChannelCommission key={commission.id} commission={commission} />)}</>;
}

function ChannelCommission({ commission: { id, percent } }: { commission: Commission }) {
  const { upsert } = useData().commissions;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = draft ?? String(percent);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (value === '' || Number(value) > 100) {
      setError('Ingresá un porcentaje entre 0 y 100.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      upsert(await commissionsApi.save({ id, percent: Number(value) }));
      setDraft(null);
      setOpen(false);
      toast('Comisión guardada');
    } catch (err) {
      setError(errorMessage(err, 'Error al guardar la comisión'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="mt-4 text-sm">
      <summary className="w-fit cursor-pointer rounded py-1 text-indigo-700 hover:text-indigo-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        Comisión de {id}: {String(percent).replace('.', ',')}%
      </summary>
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="mt-2 rounded-lg bg-gray-50 p-4">
        <div className="flex items-end gap-3">
          <div className="w-28">
            <label htmlFor={`commission-${id}`} className="block font-medium text-gray-700">{id} (%)</label>
            <MoneyInput
              id={`commission-${id}`}
              value={value}
              onChange={setDraft}
              className="mt-1 block w-full rounded-md border-gray-300 text-base shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-indigo-600 px-4 py-2 text-base text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
        {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
        <p className="mt-3 text-xs text-gray-600">
          Se descuenta del monto total de cada reserva de {id}. Si la cambiás, vale para las reservas nuevas y para las que
          se cargaron antes de esta función; las demás conservan el porcentaje con el que se cargaron.
        </p>
      </form>
    </details>
  );
}
