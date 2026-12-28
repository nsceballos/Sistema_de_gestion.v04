import { useRef, useState, type FormEvent } from 'react';
import { Receipt, Trash2 } from 'lucide-react';
import { guestsApi, type Guest, type Payment, type PaymentMethod } from '../../lib/api';
import { useData } from '../../lib/dataContext';
import { errorMessage } from '../../lib/format';
import { todayISO } from '../../lib/reservations';
import MoneyInput from '../MoneyInput';
import { formatArs, formatDay } from './utils';

const METHODS: Exclude<PaymentMethod, ''>[] = ['Efectivo', 'Transferencia', 'Mercado Pago', 'Plataforma', 'Otro'];

const INPUT = 'mt-1 block w-full min-w-0 rounded-md border-gray-300 px-2.5 shadow-sm focus:border-indigo-500 focus:ring-indigo-500';
const ICON =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-40';

interface Props {
  guest: Guest;
  onCreateReceipt: (guest: Guest, payment: Payment) => void;
}

/** Qué se cobró de una reserva y el alta de un cobro nuevo */
export default function PaymentsSection({ guest, onCreateReceipt }: Props) {
  const { upsert, load } = useData().guests;
  const [amount, setAmount] = useState(String(guest.balance_ars));
  const [date, setDate] = useState(todayISO);
  const [method, setMethod] = useState<PaymentMethod>('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const busy = useRef(false);

  const run = async (action: () => Promise<Guest>, done: string, fallback: string) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setMessage(null);
    try {
      const updated = await action();
      upsert(updated);
      setAmount(String(updated.balance_ars));
      setMethod('');
      setMessage({ text: done, error: false });
    } catch (err) {
      setMessage({ text: errorMessage(err, fallback), error: true });
      // Pudo haberse guardado aunque la respuesta no llegó: la ficha muestra el estado real
      void load();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const value = Math.round(Number(amount) * 100) / 100;
    if (!(value > 0)) return setMessage({ text: 'Ingresá cuánto cobraste.', error: true });
    if (value > guest.balance_ars) {
      return setMessage({ text: `El saldo es de $${formatArs(guest.balance_ars)}: no se puede cobrar más que eso.`, error: true });
    }
    if (!date) return setMessage({ text: 'Ingresá la fecha del cobro.', error: true });
    void run(
      async () => (await guestsApi.addPayment(guest.id, { payment_date: date, amount_ars: value, method, note: '' })).guest,
      'Cobro registrado.',
      'Error al registrar el cobro',
    );
  };

  const handleDelete = (payment: Payment) => {
    if (!window.confirm(`¿Eliminar el cobro de $${formatArs(payment.amount_ars)} del ${formatDay(payment.payment_date)}?`)) return;
    void run(
      async () => (await guestsApi.deletePayment(guest.id, payment.id)).guest,
      'Cobro eliminado.',
      'Error al eliminar el cobro',
    );
  };

  const owes = guest.balance_ars > 0;

  return (
    <section aria-labelledby="payments-title" className="mt-4">
      <h3 id="payments-title" className="text-sm font-semibold text-gray-900">Cobros</h3>
      <ul className="mt-1 divide-y divide-gray-100 text-sm">
        {guest.deposit_ars > 0 && (
          <li className="flex items-center justify-between gap-2 py-2">
            <span className="text-gray-700">Seña</span>
            <span className="font-medium tabular-nums">${formatArs(guest.deposit_ars)}</span>
          </li>
        )}
        {guest.payments.map((payment) => (
          <li key={payment.id} className="flex items-center gap-1 py-1">
            <span className="min-w-0 flex-1 text-gray-700">
              {formatDay(payment.payment_date)}
              {(payment.method || payment.note) && (
                <span className="block text-xs text-gray-600">{[payment.method, payment.note].filter(Boolean).join(' · ')}</span>
              )}
            </span>
            <span className="font-medium tabular-nums">${formatArs(payment.amount_ars)}</span>
            <button
              type="button"
              onClick={() => onCreateReceipt(guest, payment)}
              title="Generar recibo de este cobro"
              aria-label={`Generar recibo del cobro de $${formatArs(payment.amount_ars)}`}
              className={`${ICON} text-slate-600`}
            >
              <Receipt className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleDelete(payment)}
              disabled={saving}
              title="Eliminar cobro"
              aria-label={`Eliminar cobro de $${formatArs(payment.amount_ars)}`}
              className={`${ICON} -ml-1 text-red-600`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
        <li className="flex items-center justify-between gap-2 py-2 font-semibold">
          <span>{owes ? 'Falta cobrar' : 'Cobrada por completo'}</span>
          {owes && <span className="tabular-nums">${formatArs(guest.balance_ars)}</span>}
        </li>
      </ul>

      {owes && (
        <form onSubmit={handleSubmit} noValidate className="mt-1 rounded-lg bg-gray-50 p-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pay-amount" className="block text-sm font-medium text-gray-700">Cobraste (ARS)</label>
              <MoneyInput id="pay-amount" value={amount} onChange={setAmount} className={INPUT} />
            </div>
            <div>
              <label htmlFor="pay-date" className="block text-sm font-medium text-gray-700">Fecha</label>
              <input
                id="pay-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={`${INPUT} max-sm:px-1.5`}
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="pay-method" className="block text-sm font-medium text-gray-700">Forma de pago</label>
              <select id="pay-method" value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)} className={INPUT}>
                <option value="">Sin especificar</option>
                {METHODS.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="mt-3 w-full rounded-md bg-indigo-600 px-4 py-2 text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Guardando...' : 'Registrar cobro'}
          </button>
        </form>
      )}
      <p role="status" className={`text-sm ${message ? 'mt-2' : ''} ${message?.error ? 'text-red-700' : 'text-green-700'}`}>
        {message?.text}
      </p>
    </section>
  );
}
