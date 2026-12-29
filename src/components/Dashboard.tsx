import { useMemo, useState } from 'react';
import { endOfMonth, format, getDaysInMonth, isValid, parseISO, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowUpCircle, ArrowDownCircle } from 'lucide-react';
import type { Guest } from '../lib/api';
import { useData } from '../lib/dataContext';
import { CABINS, isActive, todayISO } from '../lib/reservations';
import { incomeOf, occupiedNights, type Currency } from '../lib/finance';
import { formatMoney } from '../lib/format';
import ChannelNotice from './channels/ChannelNotice';
import FinancialSummary from './finance/FinancialSummary';
import LoadError from './LoadError';
import Spinner from './Spinner';
import type { ReservationPrefill } from './reservations/ReservationForm';
import TodayPanel from './TodayPanel';
import UnsettledNotice from './UnsettledNotice';

// ─── Helpers ───────────────────────────────────────────────────────────────

const fmt = (value: number) => formatMoney(value, 0);

/** "1 noche", "3 noches" */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Formatea una fecha YYYY-MM-DD; si en la planilla hay otra cosa, muestra ese texto (format() lanzaría un error) */
const formatDate = (value: string, pattern: string): string => {
  const date = parseISO(value.slice(0, 10));
  return isValid(date) ? format(date, pattern, { locale: es }) : value || 'Sin fecha';
};

// ─── Types ─────────────────────────────────────────────────────────────────

interface ActivityItem {
  id: string;
  date: string;
  type: 'ingreso' | 'gasto';
  description: string;
  amount_usd: number;
  amount_ars: number;
}

interface CabinOccupancy {
  cabin: number;
  nights: number;
  percent: number;
}

// ─── Main component ────────────────────────────────────────────────────────

interface Props {
  onOpenReservation: (guest: Guest) => void;
  onCreateReceipt: (guest: Guest) => void;
  /** Abre el formulario de una reserva nueva con esos datos */
  onAddReservation: (prefill: ReservationPrefill) => void;
}

export default function Dashboard({ onOpenReservation, onCreateReceipt, onAddReservation }: Props) {
  const { guests: guestsData, expenses: expensesData, commissions } = useData();
  const guests = guestsData.items;
  const expenses = expensesData.items;
  const [currency, setCurrency] = useState<Currency>('USD');

  // Fecha local de hoy: si la pestaña queda abierta de un día para otro, se recalcula al renderizar
  const today = todayISO();

  // ── Ocupación del mes actual por cabaña ────────────────────────────────
  const occupancy = useMemo(() => {
    const monthDate = startOfMonth(parseISO(today));
    const month = { start: format(monthDate, 'yyyy-MM-dd'), end: format(endOfMonth(monthDate), 'yyyy-MM-dd') };
    const daysInMonth = getDaysInMonth(monthDate);
    const cabins: CabinOccupancy[] = CABINS.map((cabin) => {
      const nights = occupiedNights(guests, cabin, month);
      return { cabin, nights, percent: Math.round((nights / daysInMonth) * 100) };
    });
    return { monthName: format(monthDate, 'MMMM', { locale: es }), daysInMonth, cabins };
  }, [guests, today]);

  // ── Actividad reciente (últimos 12 movimientos) ────────────────────────
  const recentActivity = useMemo<ActivityItem[]>(() => {
    const incomeItems: ActivityItem[] = guests.filter((g) => isActive(g) || g.retained_ars > 0).map((g) => ({
      id: `g-${g.id}`,
      date: g.check_in_date,
      type: 'ingreso',
      description: `${g.guest_name.trim() ? `${g.guest_name.trim()} · ` : ''}Cabaña ${g.cabin_number} · ${isActive(g) ? plural(g.num_nights, 'noche', 'noches') : 'cancelada'}`,
      amount_usd: incomeOf(g, 'USD'),
      amount_ars: incomeOf(g, 'ARS'),
    }));

    const expenseItems: ActivityItem[] = expenses.map((e) => ({
      id: `e-${e.id}`,
      date: e.expense_date,
      type: 'gasto',
      description: `${e.category}${e.description ? ' · ' + e.description : ''}`,
      amount_usd: e.amount_usd,
      amount_ars: e.amount_ars,
    }));

    // Sólo movimientos hasta hoy: las reservas futuras ya se ven en la agenda
    return [...incomeItems, ...expenseItems]
      .filter((item) => item.date.slice(0, 10) <= today)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12);
  }, [guests, expenses, today]);

  const waiting = [guestsData, expensesData].some(({ loaded, error }) => !loaded && !error);
  if (waiting) return <Spinner />;

  const prefix = currency === 'USD' ? '$' : 'ARS ';

  return (
    <div className="space-y-5">

      {guestsData.error && <LoadError message={guestsData.error} onRetry={() => void guestsData.load()} />}
      {expensesData.error && <LoadError message={expensesData.error} onRetry={() => void expensesData.load()} />}
      {commissions.error && <LoadError message={commissions.error} onRetry={() => void commissions.load()} />}

      <TodayPanel guests={guests} today={today} onOpen={onOpenReservation} onCreateReceipt={onCreateReceipt} />

      {/* Sin las reservas cargadas, todo lo del canal parecería nuevo */}
      {guestsData.loaded && (
        <ChannelNotice guests={guests} today={today} onOpen={onOpenReservation} onAdd={onAddReservation} />
      )}

      <UnsettledNotice guests={guests} today={today} onOpen={onOpenReservation} />

      {/* ── Ocupación del mes ── */}
      <section className="bg-white shadow-sm rounded-xl p-4 sm:p-6">
        <h2 className="text-base font-semibold text-gray-700 mb-4">Ocupación de {occupancy.monthName}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {occupancy.cabins.map(({ cabin, nights, percent }) => (
            <div key={cabin}>
              <div className="flex items-baseline justify-between text-sm mb-1.5">
                <span className="font-medium text-gray-700">Cabaña {cabin}</span>
                <span className="text-gray-500">
                  {nights} de {occupancy.daysInMonth} noches ·{' '}
                  <span className="font-semibold text-gray-800">{percent}%</span>
                </span>
              </div>
              <div
                className="h-2.5 w-full rounded-full bg-gray-100 overflow-hidden"
                role="progressbar"
                aria-label={`Ocupación de la cabaña ${cabin}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
              >
                <div className="h-full rounded-full bg-indigo-500" style={{ width: `${percent}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <FinancialSummary
        guests={guests}
        expenses={expenses}
        commissions={commissions.items}
        today={today}
        currency={currency}
        onCurrencyChange={setCurrency}
      />

      {/* ── Actividad reciente ── */}
      {recentActivity.length > 0 && (
        <section className="bg-white shadow-sm rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100">
            <h2 className="text-base font-semibold text-gray-700">Actividad reciente</h2>
          </div>
          <ul className="divide-y divide-gray-100">
            {recentActivity.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                {item.type === 'ingreso' ? (
                  <ArrowUpCircle className="h-8 w-8 text-green-500 shrink-0" />
                ) : (
                  <ArrowDownCircle className="h-8 w-8 text-red-400 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{item.description}</p>
                  <p className="text-xs text-gray-400">
                    {formatDate(item.date, "d 'de' MMMM yyyy")}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`text-sm font-semibold ${item.type === 'ingreso' ? 'text-green-600' : 'text-red-500'}`}>
                    {item.type === 'ingreso' ? '+' : '-'}{prefix}
                    {fmt(currency === 'USD' ? item.amount_usd : item.amount_ars)}
                  </p>
                  <p className="text-xs text-gray-400 uppercase">{currency}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
