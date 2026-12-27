import { addMonths, format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  compareModesFor, type CompareMode, type Currency, type PeriodKind, type PeriodSelection,
} from '../../lib/finance';

const KINDS: { value: PeriodKind; label: string }[] = [
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
  { value: 'last12', label: '12 meses' },
  { value: 'custom', label: 'Fechas' },
];

const COMPARE_LABELS: Record<CompareMode, string> = {
  year: 'Un año antes',
  previous: 'Período anterior',
  other: 'Otro período…',
  none: 'Sin comparar',
};

const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const name = format(new Date(2026, i, 1), 'MMMM', { locale: es });
  return { value: String(i + 1).padStart(2, '0'), label: name.charAt(0).toUpperCase() + name.slice(1) };
});

const SELECT = 'h-9 rounded-md border-gray-300 py-1 pl-2 pr-8 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500';
const DATE = 'h-9 min-w-0 flex-1 rounded-md border-gray-300 px-2 py-1 text-sm shadow-sm focus:border-indigo-500 focus:ring-indigo-500 sm:flex-none';
const ARROW = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-gray-300 text-gray-600 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

interface PickerProps {
  /** Para los nombres accesibles: "Período" o "Comparación" */
  name: string;
  selection: PeriodSelection;
  years: number[];
  onChange: (changes: Partial<PeriodSelection>) => void;
}

/** Selector del período según su tipo: mes y año, sólo año, o desde / hasta */
function PeriodPicker({ name, selection, years, onChange }: PickerProps) {
  const { kind, month, year, from, to } = selection;

  if (kind === 'last12') return null;

  if (kind === 'custom') {
    return (
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <input type="date" aria-label={`${name}: desde`} value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value })} className={DATE} />
        <span className="text-sm text-gray-500">a</span>
        <input type="date" aria-label={`${name}: hasta`} value={to} min={from || undefined} onChange={(e) => onChange({ to: e.target.value })} className={DATE} />
      </div>
    );
  }

  const shownYear = kind === 'month' ? Number(month.slice(0, 4)) : year;
  const options = years.includes(shownYear) ? years : [...years, shownYear].sort((a, b) => b - a);
  const step = (delta: number) =>
    onChange(kind === 'month' ? { month: format(addMonths(parseISO(`${month}-01`), delta), 'yyyy-MM') } : { year: year + delta });
  const unit = kind === 'month' ? 'mes' : 'año';

  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => step(-1)} aria-label={`${name}: ${unit} anterior`} className={ARROW}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      {kind === 'month' && (
        <select aria-label={`${name}: mes`} value={month.slice(5)} onChange={(e) => onChange({ month: `${month.slice(0, 4)}-${e.target.value}` })} className={SELECT}>
          {MONTHS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      )}
      <select
        aria-label={`${name}: año`}
        value={shownYear}
        onChange={(e) => onChange(kind === 'month' ? { month: `${e.target.value}-${month.slice(5)}` } : { year: Number(e.target.value) })}
        className={SELECT}
      >
        {options.map((y) => (
          <option key={y} value={y}>{y}</option>
        ))}
      </select>
      <button type="button" onClick={() => step(1)} aria-label={`${name}: ${unit} siguiente`} className={ARROW}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

interface Props {
  period: PeriodSelection;
  onPeriodChange: (changes: Partial<PeriodSelection>) => void;
  mode: CompareMode;
  onModeChange: (mode: CompareMode) => void;
  other: PeriodSelection;
  onOtherChange: (changes: Partial<PeriodSelection>) => void;
  currency: Currency;
  onCurrencyChange: (currency: Currency) => void;
  /** Años para elegir, del más nuevo al más viejo */
  years: number[];
}

/** Fila de controles del resumen: período, con qué compararlo y moneda */
export default function PeriodControls({
  period, onPeriodChange, mode, onModeChange, other, onOtherChange, currency, onCurrencyChange, years,
}: Props) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div role="group" aria-label="Tipo de período" className="grid w-full grid-cols-4 rounded-md bg-gray-100 p-0.5 sm:w-auto">
        {KINDS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => onPeriodChange({ kind: value })}
            aria-pressed={period.kind === value}
            className={`h-8 whitespace-nowrap rounded px-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              period.kind === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <PeriodPicker name="Período" selection={period} years={years} onChange={onPeriodChange} />

      {/* En el celular va junto al período; en pantallas anchas, al final de la fila */}
      <select aria-label="Moneda" value={currency} onChange={(e) => onCurrencyChange(e.target.value as Currency)} className={`${SELECT} ml-auto sm:order-last`}>
        <option value="USD">USD</option>
        <option value="ARS">ARS</option>
      </select>

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <label htmlFor="finance-compare" className="text-sm text-gray-600">Comparar con</label>
        <select id="finance-compare" value={mode} onChange={(e) => onModeChange(e.target.value as CompareMode)} className={SELECT}>
          {compareModesFor(period.kind).map((value) => (
            <option key={value} value={value}>{COMPARE_LABELS[value]}</option>
          ))}
        </select>
        {mode === 'other' && (
          <PeriodPicker name="Comparación" selection={{ ...other, kind: period.kind }} years={years} onChange={onOtherChange} />
        )}
      </div>
    </div>
  );
}
