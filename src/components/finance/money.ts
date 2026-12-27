import type { Currency } from '../../lib/finance';
import { formatMoney } from '../../lib/format';

/** "USD 1.234" / "-ARS 500.000" */
export function money(value: number, currency: Currency): string {
  const rounded = Math.round(value);
  return `${rounded < 0 ? '-' : ''}${currency} ${formatMoney(Math.abs(rounded), 0)}`;
}

const compact = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });

/** Para el eje del gráfico: "800", "1,5 M" */
export const compactMoney = (value: number): string => (Math.abs(value) < 10_000 ? formatMoney(value, 0) : compact.format(value));

export const percent = (value: number): string => `${formatMoney(value, Math.abs(value) < 10 && !Number.isInteger(value) ? 1 : 0)}%`;
