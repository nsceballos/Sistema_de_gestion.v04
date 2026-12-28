import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import type { Commission, Expense, Guest } from '../../lib/api';
import {
  changeBetween, compareModesFor, monthsOf, monthsUntil, rangeLabel, resolveComparison, resolvePeriod, summarize, yearBefore,
  type CompareMode, type Currency, type DateRange, type FinancialSummary as Summary, type PeriodSelection,
} from '../../lib/finance';
import { formatMoney } from '../../lib/format';
import { CABINS } from '../../lib/reservations';
import BreakdownTable from './BreakdownTable';
import CommissionSettings from './CommissionSettings';
import Delta from './Delta';
import PeriodControls from './PeriodControls';
import ErrorBoundary from '../ErrorBoundary';
import type { ChartPoint } from './SummaryChart';
import { money, percent } from './money';

// La librería de gráficos es pesada: se baja aparte para que el panel aparezca antes
const SummaryChart = lazy(() => import('./SummaryChart'));

/** Meses que muestra el gráfico al elegir uno solo: 13, para que entre el mismo mes del año anterior */
const CONTEXT_MONTHS = 13;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function selectionFrom(range: DateRange): Omit<PeriodSelection, 'kind'> {
  return { month: range.start.slice(0, 7), year: Number(range.start.slice(0, 4)), from: range.start, to: range.end };
}

interface TileProps {
  label: string;
  value: string;
  detail?: string;
  /** Valor y variación del período de comparación; null si no se compara o no hay datos */
  base: { value: string; delta: ReactNode } | null;
  primary?: boolean;
}

function Tile({ label, value, detail, base, primary = false }: TileProps) {
  return (
    <div className="min-w-0 rounded-lg border border-gray-200 p-3 sm:p-4">
      <dt className="text-xs font-medium text-gray-600 sm:text-sm">{label}</dt>
      <dd className={`mt-1 break-words font-semibold text-gray-900 ${primary ? 'text-base sm:text-2xl' : 'text-base sm:text-xl'}`}>{value}</dd>
      {detail && <dd className="text-xs text-gray-500">{detail}</dd>}
      {base && (
        <dd className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs sm:text-sm">
          {base.delta}
          <span className="whitespace-nowrap text-gray-500">antes {base.value}</span>
        </dd>
      )}
    </div>
  );
}

interface Props {
  guests: Guest[];
  expenses: Expense[];
  commissions: Commission[];
  today: string;
  currency: Currency;
  onCurrencyChange: (currency: Currency) => void;
}

/** Resumen financiero de un período a elección, comparado con otro */
export default function FinancialSummary({ guests, expenses, commissions, today, currency, onCurrencyChange }: Props) {
  const [period, setPeriod] = useState<PeriodSelection>(() => ({
    kind: 'month',
    month: today.slice(0, 7),
    year: Number(today.slice(0, 4)),
    from: `${today.slice(0, 7)}-01`,
    to: today,
  }));
  const [chosenMode, setChosenMode] = useState<CompareMode>('year');
  const [other, setOther] = useState<PeriodSelection>(period);

  // La opción elegida puede no existir para el tipo de período actual (p. ej. "Período anterior" en un año)
  const mode = compareModesFor(period.kind).includes(chosenMode) ? chosenMode : 'year';

  const range = useMemo(() => resolvePeriod(period, today), [period, today]);
  const compareRange = useMemo(
    () => (range ? resolveComparison(range, mode, { ...other, kind: period.kind }, today) : null),
    [range, mode, other, period.kind, today],
  );

  const handleModeChange = (next: CompareMode) => {
    // "Otro período" arranca desde lo que se estaba comparando
    if (next === 'other' && range) setOther({ kind: period.kind, ...selectionFrom(compareRange ?? yearBefore(range)) });
    setChosenMode(next);
  };

  const handlePeriodChange = (changes: Partial<PeriodSelection>) => {
    const next = { ...period, ...changes };
    // Al cambiar de tipo, la comparación a mano vuelve a "un año antes": lo elegido era de otro tipo
    if (changes.kind && changes.kind !== period.kind && mode === 'other') setChosenMode('year');
    setPeriod(next);
  };

  const years = useMemo(() => {
    const current = Number(today.slice(0, 4));
    const loaded = [...guests.map((g) => g.check_in_date), ...expenses.map((e) => e.expense_date)]
      .map((date) => Number(date.slice(0, 4)))
      .filter((year) => year >= 2000 && year < 2100);
    const first = Math.min(current - 1, ...loaded);
    const last = Math.max(current, ...loaded);
    return Array.from({ length: last - first + 1 }, (_, i) => last - i);
  }, [guests, expenses, today]);

  const results = useMemo(() => {
    if (!range) return null;
    const of = (r: DateRange) => summarize(guests, expenses, r, currency, CABINS, today, commissions);
    const totals = (r: DateRange | undefined) => (r ? of(r) : null);

    let points: ChartPoint[];
    if (period.kind === 'month') {
      points = monthsUntil(range, CONTEXT_MONTHS).map((month) => ({
        key: month.start,
        range: month,
        current: totals(month),
        compareRange: null,
        compare: null,
        role: month.start === range.start ? 'selected' : month.start === compareRange?.start ? 'compared' : 'context',
      }));
    } else {
      const months = monthsOf(range);
      const compareMonths = compareRange ? monthsOf(compareRange) : [];
      points = Array.from({ length: Math.max(months.length, compareMonths.length) }, (_, i) => ({
        key: String(i),
        range: months[i] ?? null,
        current: totals(months[i]),
        compareRange: compareMonths[i] ?? null,
        compare: totals(compareMonths[i]),
      }));
    }
    return { current: of(range), compare: compareRange ? of(compareRange) : null, points };
  }, [guests, expenses, commissions, range, compareRange, period.kind, currency, today]);

  const periodLabel = range ? capitalize(rangeLabel(range)) : '';
  const compareLabel = compareRange ? capitalize(rangeLabel(compareRange)) : null;

  return (
    <section className="rounded-xl bg-white p-4 shadow-sm sm:p-6">
      <h2 className="mb-4 text-base font-semibold text-gray-700">Resumen financiero</h2>

      <PeriodControls
        period={period}
        onPeriodChange={handlePeriodChange}
        mode={mode}
        onModeChange={handleModeChange}
        other={other}
        onOtherChange={(changes) => setOther((prev) => ({ ...prev, ...changes }))}
        currency={currency}
        onCurrencyChange={onCurrencyChange}
        years={years}
      />

      {!results ? (
        <p role="status" className="mt-6 rounded-md bg-gray-50 p-4 text-sm text-gray-600">
          Elegí una fecha de inicio y una de fin posterior (hasta 10 años) para ver el resumen.
        </p>
      ) : (
        <Results
          {...results}
          periodLabel={periodLabel}
          compareLabel={compareLabel}
          comparisonIncomplete={mode === 'other' && !compareRange}
          currency={currency}
          singleMonth={period.kind === 'month'}
        />
      )}
      <CommissionSettings />
    </section>
  );
}

function collectedText({ income, pending }: Summary, currency: Currency): string | undefined {
  if (income <= 0) return undefined;
  return Math.round(pending) > 0 ? `Por cobrar: ${money(pending, currency)}` : 'Todo cobrado';
}

interface ResultsProps {
  current: Summary;
  compare: Summary | null;
  points: ChartPoint[];
  periodLabel: string;
  compareLabel: string | null;
  /** Se eligió "Otro período" pero las fechas todavía no son válidas */
  comparisonIncomplete: boolean;
  currency: Currency;
  singleMonth: boolean;
}

function Results({
  current, compare, points, periodLabel, compareLabel, comparisonIncomplete, currency, singleMonth,
}: ResultsProps) {
  // Sin nada cargado en el otro período, una "variación" contra cero sería engañosa
  const base = compare?.hasData ? compare : null;

  const amountDelta = (value: number, before: number, upIsGood = true) => {
    const { diff, percent: pct } = changeBetween(value, before);
    return <Delta diff={Math.round(diff)} text={pct !== null ? percent(Math.abs(pct)) : money(Math.abs(diff), currency)} upIsGood={upIsGood} />;
  };
  const amountTile = (value: number, before: number | undefined, upIsGood = true) =>
    before === undefined ? null : { value: money(before, currency), delta: amountDelta(value, before, upIsGood) };

  const occupancyDiff = base ? Math.round(current.occupancy) - Math.round(base.occupancy) : 0;
  const reservationsDiff = base ? current.reservations - base.reservations : 0;

  const notes: string[] = [];
  if (comparisonIncomplete) notes.push('Elegí las fechas del período con el que querés comparar.');
  if (compare && !base) {
    notes.push(`No hay reservas ni gastos cargados en ${compareLabel?.toLowerCase()}: no hay con qué comparar. Si cargás los de ese período, la comparación aparece sola.`);
  }
  if (current.upcoming > 0) {
    notes.push(
      current.upcoming === 1
        ? `${periodLabel} incluye 1 reserva que todavía no empezó.`
        : `${periodLabel} incluye ${current.upcoming} reservas que todavía no empezaron.`,
    );
  }
  if (base && currency === 'ARS') notes.push('En pesos, la variación incluye la inflación. Para comparar, conviene USD.');

  return (
    <>
      <p className="mt-5 text-sm text-gray-600" aria-live="polite">
        <span className="font-semibold text-gray-900">{periodLabel}</span>
        {compareLabel && <> comparado con <span className="font-semibold text-gray-900">{compareLabel}</span></>}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Tile label="Ingresos" value={money(current.income, currency)} detail={collectedText(current, currency)} base={amountTile(current.income, base?.income)} primary />
        <Tile label="Gastos" value={money(current.expenses, currency)} detail={current.commissions > 0 ? `Incluye ${money(current.commissions, currency)} de comisión` : undefined} base={amountTile(current.expenses, base?.expenses, false)} primary />
        <Tile
          label="Ganancia"
          value={money(current.profit, currency)}
          detail={current.income > 0 ? `${percent(Math.round((current.profit / current.income) * 100))} de los ingresos` : undefined}
          base={amountTile(current.profit, base?.profit)}
          primary
        />
        <Tile
          label="Reservas"
          value={String(current.reservations)}
          base={base && { value: String(base.reservations), delta: <Delta diff={reservationsDiff} text={String(Math.abs(reservationsDiff))} /> }}
        />
        <Tile
          label="Ocupación"
          value={percent(Math.round(current.occupancy))}
          detail={`${formatMoney(current.occupiedNights, 0)} de ${formatMoney(current.availableNights, 0)} noches`}
          base={base && {
            value: percent(Math.round(base.occupancy)),
            delta: <Delta diff={occupancyDiff} text={`${Math.abs(occupancyDiff)} ${Math.abs(occupancyDiff) === 1 ? 'pt' : 'pts'}`} />,
          }}
        />
        <Tile
          label="Promedio por noche"
          value={current.averageRate !== null ? money(current.averageRate, currency) : '—'}
          base={current.averageRate !== null && base && base.averageRate !== null ? amountTile(current.averageRate, base.averageRate) : null}
        />
      </dl>

      {notes.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs text-gray-600">
          {notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}

      {points.length > 1 && (
        <div className="mt-6">
          <ErrorBoundary>
            <Suspense fallback={<div className="h-80" aria-hidden="true" />}>
              <SummaryChart
                points={points}
                currency={currency}
                title={singleMonth ? 'Últimos 13 meses' : 'Mes a mes'}
                periodLabel={periodLabel}
                compareLabel={compareLabel}
              />
            </Suspense>
          </ErrorBoundary>
          <MonthlyTable points={points} currency={currency} />
        </div>
      )}

      <div className="mt-6">
        <BreakdownTable current={current} compare={base} currency={currency} periodLabel={periodLabel} compareLabel={compareLabel} />
      </div>

      <p className="mt-4 text-xs text-gray-500">
        Cada reserva cuenta entera en el mes de su fecha de entrada, esté cobrada o no. De las canceladas cuenta sólo lo que no
        se devolvió. La ocupación reparte las noches en el mes que corresponde.
      </p>
    </>
  );
}

/** Los números del gráfico, para leerlos sin pasar el mouse */
function MonthlyTable({ points, currency }: { points: ChartPoint[]; currency: Currency }) {
  const rows = points
    .flatMap((point) => [
      { range: point.range, totals: point.current },
      { range: point.compareRange, totals: point.compare },
    ])
    .filter((row): row is { range: DateRange; totals: Summary } => row.range !== null && row.totals !== null)
    .filter((row) => row.totals.hasData)
    .filter((row, i, all) => all.findIndex((r) => r.range.start === row.range.start && r.range.end === row.range.end) === i)
    .sort((a, b) => b.range.start.localeCompare(a.range.start));

  if (rows.length === 0) return null;

  return (
    <details className="mt-3 text-sm">
      <summary className="w-fit cursor-pointer rounded text-indigo-700 hover:text-indigo-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
        Ver los números mes a mes
      </summary>
      <table className="mt-2 w-full">
        <thead>
          <tr className="border-b border-gray-200 text-xs text-gray-500">
            {[`Mes (${currency})`, 'Ingresos', 'Gastos', 'Ganancia'].map((header, i) => (
              <th key={header} scope="col" className={`py-2 font-medium ${i === 0 ? 'pr-2 text-left' : 'pl-2 text-right'}`}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ range, totals }) => (
            <tr key={range.start + range.end} className="border-b border-gray-100">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal text-gray-700">{capitalize(rangeLabel(range))}</th>
              {[totals.income, totals.expenses, totals.profit].map((value, i) => (
                <td key={i} className="py-1.5 pl-2 text-right tabular-nums text-gray-900">{formatMoney(value, 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-gray-500">Sólo aparecen los meses con reservas o gastos cargados.</p>
    </details>
  );
}
