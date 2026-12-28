import { Fragment } from 'react';
import { breakdownRows, changeBetween, type Currency, type FinancialSummary } from '../../lib/finance';
import { formatMoney } from '../../lib/format';
import Delta from './Delta';
import { money, percent } from './money';

interface Props {
  current: FinancialSummary;
  compare: FinancialSummary | null;
  currency: Currency;
  periodLabel: string;
  compareLabel: string | null;
}

/** De dónde vienen los ingresos y en qué se fueron los gastos, lado a lado con el otro período */
export default function BreakdownTable({ current, compare, currency, periodLabel, compareLabel }: Props) {
  const byCabin = current.hasCabinExpenses || Boolean(compare?.hasCabinExpenses);
  const groups = [
    { title: 'Ingresos por cabaña', key: 'incomeByCabin' as const, total: current.income, upIsGood: true },
    { title: 'Ingresos por canal', key: 'incomeBySource' as const, total: current.income, upIsGood: true },
    { title: 'Gastos por categoría', key: 'expensesByCategory' as const, total: current.expenses, upIsGood: false },
    // Sin gastos asignados a una cabaña, estos dos no agregan nada
    ...(byCabin
      ? [
          { title: 'Gastos por cabaña (sin comisiones)', key: 'expensesByCabin' as const, total: current.expenses - current.commissions, upIsGood: false },
          { title: 'Ganancia por cabaña', key: 'profitByCabin' as const, total: 0, upIsGood: true },
        ]
      : []),
  ];
  const cell = 'py-2 pl-2 text-right tabular-nums align-top';

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-gray-200 text-xs text-gray-500">
          <th scope="col" className="py-2 pr-2 text-left font-medium">Detalle en {currency}</th>
          <th scope="col" className="py-2 pl-2 text-right font-medium">{periodLabel}</th>
          {compare && <th scope="col" className="py-2 pl-2 text-right font-medium">{compareLabel}</th>}
          {compare && <th scope="col" className="hidden py-2 pl-2 text-right font-medium sm:table-cell">Variación</th>}
        </tr>
      </thead>
      <tbody>
        {groups.map(({ title, key, total, upIsGood }) => {
          const rows = breakdownRows(current[key], compare?.[key] ?? null);
          return (
            <Fragment key={key}>
              <tr>
                <th scope="colgroup" colSpan={4} className="pb-1 pt-4 text-left font-semibold text-gray-800">{title}</th>
              </tr>
              {key === 'profitByCabin' && (
                <tr><td colSpan={4} className="pb-1 text-xs text-gray-500">Los gastos de las dos cabañas se reparten por igual.</td></tr>
              )}
              {rows.length === 0 && (
                <tr><td colSpan={4} className="py-2 text-gray-500">Nada cargado en este período</td></tr>
              )}
              {rows.map((row) => {
                const change = changeBetween(row.current, row.base);
                const delta = (
                  <Delta
                    diff={Math.round(change.diff)}
                    text={change.percent !== null ? percent(Math.abs(change.percent)) : formatMoney(Math.abs(change.diff), 0)}
                    upIsGood={upIsGood}
                  />
                );
                return (
                  <tr key={row.name} className="border-b border-gray-100">
                    <th scope="row" className="break-words py-2 pr-2 text-left align-top font-normal text-gray-700">{row.name}</th>
                    <td className={`${cell} text-gray-900`}>
                      {formatMoney(row.current, 0)}
                      {total > 0 && <span className="block text-xs text-gray-500">{percent(Math.round((row.current / total) * 100))}</span>}
                    </td>
                    {compare && (
                      <td className={`${cell} text-gray-600`}>
                        {formatMoney(row.base, 0)}
                        {/* En el celular no entra la cuarta columna: la variación va debajo */}
                        <span className="block text-xs sm:hidden">{delta}</span>
                      </td>
                    )}
                    {compare && <td className={`${cell} hidden sm:table-cell`}>{delta}</td>}
                  </tr>
                );
              })}
            </Fragment>
          );
        })}
        <tr>
          <th scope="row" className="pt-4 text-left font-semibold text-gray-800">{byCabin ? 'Ganancia total' : 'Ganancia'}</th>
          <td className="pl-2 pt-4 text-right font-semibold tabular-nums text-gray-900">{money(current.profit, currency)}</td>
          {compare && <td className="pl-2 pt-4 text-right font-semibold tabular-nums text-gray-700">{money(compare.profit, currency)}</td>}
          {compare && <td className="hidden sm:table-cell" />}
        </tr>
      </tbody>
    </table>
  );
}
