import { getRows, appendRow } from './sheets.js';
import { parseAmount } from './validation.js';

const NUMERIC_FIELDS = new Set([
  'num_guests', 'num_nights', 'cabin_number', 'total_amount_usd', 'total_amount_ars', 'deposit_usd', 'deposit_ars',
  'balance_usd', 'balance_ars', 'amount_usd', 'amount_ars', 'exchange_rate', 'number', 'commission_percent', 'retained_ars',
]);

/**
 * Fila que devolvió un DELETE, lista para volver a la hoja ("Deshacer"). Conserva todas las
 * columnas, incluidas las propias del usuario. null si no es una fila válida.
 */
export function readDeletedRow(body) {
  const row = body?.row;
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  if (typeof row.id !== 'string' || row.id.trim() === '') return null;
  const result = {};
  for (const [key, value] of Object.entries(row)) {
    if (!['string', 'number', 'boolean'].includes(typeof value)) return null;
    result[key] = NUMERIC_FIELDS.has(key) && value !== '' ? parseAmount(value) : value;
  }
  return result;
}

/**
 * Vuelve a agregar una fila eliminada con su mismo id. Si ya está en la hoja (doble toque en
 * "Deshacer") no la duplica. `check` puede devolver un conflicto para no restaurarla.
 */
export async function restoreRow(sheetName, row, check = () => null) {
  const existing = await getRows(sheetName);
  if (existing.some(r => String(r.id) === row.id)) return { restored: false };
  const conflict = check(existing);
  if (conflict) return { restored: false, conflict };
  await appendRow(sheetName, row);
  return { restored: true };
}
