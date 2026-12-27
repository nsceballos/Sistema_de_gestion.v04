import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps,
} from 'recharts';
import { rangeLabel, type Currency, type DateRange, type FinancialSummary } from '../../lib/finance';
import { compactMoney, money } from './money';

type Metric = 'income' | 'expenses' | 'profit';

/** Un mes del período y, si se compara, el que le corresponde en el otro período */
export interface ChartPoint {
  key: string;
  range: DateRange | null;
  current: FinancialSummary | null;
  compareRange: DateRange | null;
  compare: FinancialSummary | null;
  /** Sólo en la vista de un mes: qué representa esta barra dentro de los últimos meses */
  role?: 'selected' | 'compared' | 'context';
}

const METRICS: { value: Metric; label: string }[] = [
  { value: 'income', label: 'Ingresos' },
  { value: 'expenses', label: 'Gastos' },
  { value: 'profit', label: 'Ganancia' },
];

// Un color para el período elegido y gris para todo lo demás
const ACCENT = '#4f46e5';
const COMPARED = '#6b7280';
const CONTEXT = '#d1d5db';
const ROLE_COLORS = { selected: ACCENT, compared: COMPARED, context: CONTEXT };

const monthTick = (range: DateRange | null): string => (range ? format(parseISO(range.start), "MMM ''yy", { locale: es }) : '');

interface LegendItem {
  color: string;
  label: string;
}

interface Props {
  points: ChartPoint[];
  currency: Currency;
  title: string;
  periodLabel: string;
  compareLabel: string | null;
}

export default function SummaryChart({ points, currency, title, periodLabel, compareLabel }: Props) {
  const [metric, setMetric] = useState<Metric>('income');
  const highlighting = points.some((point) => point.role);
  const paired = !highlighting && points.some((point) => point.compare);
  const metricLabel = METRICS.find((m) => m.value === metric)!.label;

  const data = points.map((point) => ({
    ...point,
    label: monthTick(point.range ?? point.compareRange),
    value: point.current?.[metric] ?? null,
    base: point.compare?.[metric] ?? null,
  }));

  const legend: LegendItem[] = [];
  if (compareLabel && (paired || points.some((point) => point.role === 'compared'))) legend.push({ color: COMPARED, label: compareLabel });
  if (highlighting || paired) legend.push({ color: ACCENT, label: periodLabel });
  if (highlighting) legend.push({ color: CONTEXT, label: 'Otros meses' });

  const renderTooltip = ({ active, payload }: TooltipProps<number, string>) => {
    const point = payload?.[0]?.payload as (typeof data)[number] | undefined;
    if (!active || !point) return null;
    const rows = [
      { range: point.range, value: point.value, color: point.role ? ROLE_COLORS[point.role] : ACCENT },
      { range: point.compareRange, value: point.base, color: COMPARED },
    ];
    return (
      <div className="rounded-md border border-gray-200 bg-white px-3 py-2 text-sm shadow-md">
        <p className="mb-1 text-xs text-gray-500">{metricLabel}</p>
        {rows.map(({ range, value, color }) =>
          range && value !== null ? (
            <p key={color} className="flex items-center gap-2">
              <span className="h-0.5 w-3" style={{ backgroundColor: color }} aria-hidden="true" />
              <span className="font-semibold text-gray-900">{money(value, currency)}</span>
              <span className="text-gray-500">{rangeLabel(range)}</span>
            </p>
          ) : null,
        )}
      </div>
    );
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
        <div role="group" aria-label="Qué muestra el gráfico" className="flex rounded-md bg-gray-100 p-0.5">
          {METRICS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setMetric(value)}
              aria-pressed={metric === value}
              className={`h-7 rounded px-2.5 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                metric === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {legend.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
          {legend.map(({ color, label }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden="true" />
              {label}
            </li>
          ))}
        </ul>
      )}

      <div className="h-60 sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 5, right: 5, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%" accessibilityLayer>
            <CartesianGrid stroke="#e5e7eb" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6b7280' }} tickLine={false} axisLine={{ stroke: '#d1d5db' }} />
            <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} tickLine={false} axisLine={false} tickFormatter={compactMoney} width={52} />
            <Tooltip content={renderTooltip} cursor={{ fill: '#f3f4f6' }} />
            {metric === 'profit' && <ReferenceLine y={0} stroke="#9ca3af" />}
            {paired && <Bar dataKey="base" fill={COMPARED} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />}
            <Bar dataKey="value" fill={ACCENT} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {highlighting && data.map((point) => <Cell key={point.key} fill={ROLE_COLORS[point.role ?? 'context']} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
