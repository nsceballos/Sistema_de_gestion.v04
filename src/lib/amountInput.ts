// Lógica del campo de monto: muestra "150.000,50" mientras se escribe y guarda "150000.50".

const MAX_INTEGER_DIGITS = 12;

const digits = (text: string): string => text.replace(/\D/g, '');

const cleanInteger = (text: string): string => digits(text).replace(/^0+(?=\d)/, '').slice(0, MAX_INTEGER_DIGITS);

const group = (integer: string): string => integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export interface TypedAmount {
  /** Lo que se ve en el campo */
  text: string;
  /** Valor para el formulario: '' o un número con punto decimal */
  value: string;
  /** El usuario acaba de escribir un punto y todavía no se sabe si es de miles o decimal */
  pendingDot: boolean;
}

/** "150000.5" → "150.000,5" */
export function formatAmountValue(value: string): string {
  const number = Number(value);
  if (value.trim() === '' || !Number.isFinite(number)) return '';
  const [integer, decimals = ''] = String(Math.round(Math.abs(number) * 100) / 100).split('.');
  return group(integer) + (decimals ? `,${decimals}` : '');
}

/**
 * Interpreta lo que quedó en el campo después de una tecla. La coma siempre es decimal. Un punto escrito
 * al final queda en suspenso: con 1 o 2 dígitos detrás es decimal ("1487.5"); con 3, es de miles ("150.000").
 */
export function readTypedAmount(raw: string, pendingDot: boolean): TypedAmount {
  const comma = raw.indexOf(',');
  if (comma !== -1) {
    const integer = cleanInteger(raw.slice(0, comma)) || '0';
    const decimals = digits(raw.slice(comma + 1)).slice(0, 2);
    return { text: `${group(integer)},${decimals}`, value: decimals ? `${integer}.${decimals}` : integer, pendingDot: false };
  }

  const pending = pendingDot ? /^(.*)\.(\d{0,2})$/.exec(raw) : null;
  if (pending) {
    const integer = cleanInteger(pending[1]) || '0';
    const decimals = pending[2];
    return { text: `${group(integer)}.${decimals}`, value: decimals ? `${integer}.${decimals}` : integer, pendingDot: true };
  }

  const integer = cleanInteger(raw);
  return { text: group(integer), value: integer, pendingDot: false };
}

/** Monto pegado desde otro lado: "$ 150.000,50", "150000.50", "150,000.50". '' si no hay un número. */
export function readPastedAmount(raw: string): string {
  let text = raw.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');
  const last = Math.max(lastDot, lastComma);
  // El último separador es decimal sólo si lo siguen 1 o 2 dígitos; si no, todos son de miles
  const decimals = last !== -1 && text.length - last - 1 <= 2 ? text.slice(last + 1) : '';
  if (decimals) text = text.slice(0, last);
  const integer = cleanInteger(text);
  if (!integer) return '';
  return decimals ? `${integer}.${decimals}` : integer;
}

/** Posición del cursor en `text` que deja a su derecha la misma cantidad de dígitos que antes de formatear */
export function caretFromRight(text: string, significantRight: number): number {
  let position = text.length;
  let seen = 0;
  while (position > 0 && seen < significantRight) {
    position -= 1;
    if (/[\d,]/.test(text[position])) seen += 1;
  }
  return position;
}

export const countSignificant = (text: string): number => (text.match(/[\d,]/g) ?? []).length;
