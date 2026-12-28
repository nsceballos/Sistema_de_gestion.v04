// Lógica pura de validación y normalización (sin acceso a Google Sheets), para poder testearla.

export const CABINS = [1, 2];
export const RESERVATION_SOURCES = ['', 'Directo', 'Booking', 'Airbnb'];

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Fecha escrita a mano en la planilla: 15/8/2026 o 15/08/2026 (día/mes/año)
const DATE_AR_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

// ── Helpers genéricos ───────────────────────────────────────────────────────

function isBlank(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function toText(value) {
  return isBlank(value) ? '' : String(value).trim();
}

/** Número a partir de un number o de un string numérico; cualquier otra cosa (booleanos, objetos, '12abc') → NaN. */
function toNumberStrict(raw) {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && raw.trim() !== '') return Number(raw.trim());
  return NaN;
}

/** Convierte 'YYYY-MM-DD' a milisegundos UTC, o null si no es una fecha real. */
function parseDateUTC(value) {
  if (typeof value !== 'string') return null;
  const match = DATE_RE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

/** true si es una fecha real con formato YYYY-MM-DD (rechaza 2026-02-30, 2026-13-01, etc.). */
export function isValidDateString(value) {
  return parseDateUTC(value) !== null;
}

/**
 * Fecha 'YYYY-MM-DD' de un valor guardado en la planilla. Acepta también valores con hora
 * ('2026-12-14T00:00:00Z') tomando los primeros 10 caracteres, y fechas escritas a mano como
 * '14/12/2026' (día/mes/año). null si no hay una fecha válida.
 */
export function toDateKey(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  const ar = DATE_AR_RE.exec(text);
  const key = ar ? `${ar[3]}-${ar[2].padStart(2, '0')}-${ar[1].padStart(2, '0')}` : text.slice(0, 10);
  return isValidDateString(key) ? key : null;
}

/** Fecha para la respuesta de la API: normalizada si es válida; si no, el texto tal cual está en la planilla. */
function readDate(value) {
  return toDateKey(value) ?? toText(value);
}

/**
 * Monto guardado en la planilla. La app escribe '150000.5', pero alguien puede haberlo escrito a mano
 * como '150.000', '$ 150.000,50' o '99,5'. Un grupo final de exactamente 3 dígitos se toma como miles:
 * los montos nunca tienen 3 decimales. 0 si no es un número.
 */
export function parseAmount(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let text = String(raw ?? '').replace(/[^\d.,-]/g, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) {
    text = text.replace(/,/g, '');
  } else if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text) || /^-?\d+,\d+$/.test(text)) {
    text = text.replace(/\./g, '').replace(',', '.');
  }
  return parseFloat(text) || 0;
}

/** Noches entre dos fechas YYYY-MM-DD (diferencia de días en UTC). null si alguna fecha es inválida. */
export function computeNights(checkIn, checkOut) {
  const start = parseDateUTC(checkIn);
  const end = parseDateUTC(checkOut);
  if (start === null || end === null) return null;
  return Math.round((end - start) / DAY_MS);
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY' (si no es una fecha válida, la devuelve tal cual). */
export function formatDateAR(value) {
  if (!isValidDateString(value)) return String(value ?? '');
  const [year, month, day] = value.trim().split('-');
  return `${day}/${month}/${year}`;
}

/**
 * Lee un número no negativo. Vacío → valor por defecto (0).
 * Devuelve { value } o { error }.
 */
function readNonNegativeNumber(raw, label, { defaultValue = 0 } = {}) {
  if (isBlank(raw)) return { value: defaultValue };
  const value = toNumberStrict(raw);
  if (!Number.isFinite(value) || value < 0) {
    return { error: `${label} debe ser un número mayor o igual a 0.` };
  }
  return { value };
}

/** Porcentaje entre 0 y 100, con dos decimales. Vacío → null ("sin definir", distinto de 0) */
export function readPercent(raw) {
  if (isBlank(raw)) return { value: null };
  const value = toNumberStrict(raw);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    return { error: 'La comisión tiene que ser un porcentaje entre 0 y 100.' };
  }
  return { value: Math.round(value * 100) / 100 };
}

/** Canales que descuentan una comisión del monto cargado, y cuánto si no se configuró otra cosa */
export const DEFAULT_COMMISSIONS = { Booking: 15 };

/** Comisión vigente de cada canal: la de la hoja Comisiones o, si no hay, la de siempre */
export function readCommissions(rows) {
  return Object.entries(DEFAULT_COMMISSIONS).map(([id, fallback]) => {
    const row = (rows || []).find(r => toText(r.id) === id && !isBlank(r.percent));
    return { id, percent: row ? parseAmount(row.percent) : fallback };
  });
}

const roundCents = value => Math.round(value * 100) / 100;

// ── Reservas ────────────────────────────────────────────────────────────────

/** Número de cabaña tal como lo muestra la app (las filas viejas sin cabaña cuentan como la 1). */
export function toCabinNumber(raw) {
  return parseInt(raw, 10) || 1;
}

/** Canal normalizado ('booking' → 'Booking'); null si no es un canal válido. */
export function normalizeSource(raw) {
  const text = toText(raw);
  const match = RESERVATION_SOURCES.find(s => s.toLowerCase() === text.toLowerCase());
  return match === undefined ? null : match;
}

/**
 * Valida y normaliza el cuerpo de POST/PUT /api/guests.
 * Devuelve { value } con los campos listos para guardar, o { error } con un mensaje en español.
 * `num_nights` se calcula a partir de las fechas (se ignora el valor del cliente) y
 * `allow_overlap` nunca forma parte del resultado.
 */
export function normalizeGuestInput(body) {
  const input = body && typeof body === 'object' ? body : {};

  const checkIn = toText(input.check_in_date);
  const checkOut = toText(input.check_out_date);
  if (!isValidDateString(checkIn)) {
    return { error: 'La fecha de entrada no es válida (tiene que ser una fecha real con formato AAAA-MM-DD).' };
  }
  if (!isValidDateString(checkOut)) {
    return { error: 'La fecha de salida no es válida (tiene que ser una fecha real con formato AAAA-MM-DD).' };
  }
  if (checkOut <= checkIn) {
    return { error: 'La fecha de salida tiene que ser posterior a la fecha de entrada.' };
  }

  const cabin = toNumberStrict(input.cabin_number);
  if (!CABINS.includes(cabin)) {
    return { error: `La cabaña tiene que ser ${CABINS.join(' o ')}.` };
  }

  const guests = toNumberStrict(input.num_guests);
  if (!Number.isInteger(guests) || guests < 1) {
    return { error: 'La cantidad de huéspedes tiene que ser un número entero mayor o igual a 1.' };
  }

  const amounts = {};
  const amountFields = [
    ['total_amount_ars', 'El total en ARS'],
    ['total_amount_usd', 'El total en USD'],
    ['deposit_ars', 'La seña en ARS'],
    ['deposit_usd', 'La seña en USD'],
    ['exchange_rate', 'El tipo de cambio'],
  ];
  for (const [field, label] of amountFields) {
    const result = readNonNegativeNumber(input[field], label);
    if (result.error) return { error: result.error };
    amounts[field] = result.value;
  }
  const commission = readPercent(input.commission_percent);
  if (commission.error) return { error: commission.error };
  if (amounts.deposit_ars > amounts.total_amount_ars) {
    return { error: 'La seña no puede ser mayor que el total de la reserva.' };
  }

  const source = normalizeSource(input.source);
  if (source === null) {
    return { error: 'El canal de la reserva no es válido (opciones: Directo, Booking o Airbnb).' };
  }

  return {
    value: {
      guest_name: toText(input.guest_name),
      source,
      exchange_rate: amounts.exchange_rate,
      commission_percent: commission.value,
      check_in_date: checkIn,
      check_out_date: checkOut,
      num_guests: guests,
      num_nights: computeNights(checkIn, checkOut),
      phone_number: toText(input.phone_number),
      cabin_number: cabin,
      total_amount_usd: amounts.total_amount_usd,
      total_amount_ars: amounts.total_amount_ars,
      deposit_usd: amounts.deposit_usd,
      deposit_ars: amounts.deposit_ars,
      balance_usd: amounts.total_amount_usd - amounts.deposit_usd,
      balance_ars: amounts.total_amount_ars - amounts.deposit_ars,
      comments: isBlank(input.comments) ? '' : String(input.comments).trim(),
    },
  };
}

/**
 * Campos que, en un PUT, se conservan si el cliente no los manda (por ejemplo una pestaña con
 * una versión vieja de la app abierta): así no se borra el nombre, el canal ni el tipo de cambio.
 */
export const GUEST_FIELDS_KEPT_IF_ABSENT = ['guest_name', 'source', 'exchange_rate', 'commission_percent'];
export const EXPENSE_FIELDS_KEPT_IF_ABSENT = ['exchange_rate', 'cabin_number', 'recurring'];

/** Copia de `value` sin los campos de `fields` que no vienen en el cuerpo original. */
export function omitAbsentFields(value, body, fields) {
  const input = body && typeof body === 'object' ? body : {};
  const result = { ...value };
  for (const field of fields) {
    if (input[field] === undefined) delete result[field];
  }
  return result;
}

/** Una reserva cancelada tiene la fecha en que se canceló */
export const isCancelled = guest => !isBlank(guest?.cancelled_at);

/** Dos rangos [entrada, salida) se superponen. La salida de uno el mismo día que la entrada del otro NO es superposición. */
export function rangesOverlap(aIn, aOut, bIn, bOut) {
  return aIn < bOut && bIn < aOut;
}

/**
 * Busca otra reserva de la misma cabaña que se superponga con `candidate`.
 * `excludeId` permite ignorar la propia reserva al editarla. Las filas con fechas inválidas y las
 * reservas canceladas se ignoran.
 * Si hay varias, devuelve la de entrada más temprana.
 */
export function findOverlap(candidate, guests, { excludeId } = {}) {
  const cabin = Number(candidate.cabin_number);
  const conflicts = (guests || []).filter(g => {
    if (!g || (excludeId !== undefined && g.id === excludeId) || isCancelled(g)) return false;
    if (toCabinNumber(g.cabin_number) !== cabin) return false;
    const gIn = toDateKey(g.check_in_date);
    const gOut = toDateKey(g.check_out_date);
    if (!gIn || !gOut) return false;
    return rangesOverlap(candidate.check_in_date, candidate.check_out_date, gIn, gOut);
  });
  if (conflicts.length === 0) return null;
  return conflicts.reduce((first, g) => (toDateKey(g.check_in_date) < toDateKey(first.check_in_date) ? g : first));
}

/** Cuerpo de la respuesta 409 para una reserva superpuesta. */
export function buildOverlapResponse(conflict) {
  const guestName = toText(conflict.guest_name);
  const phone = toText(conflict.phone_number);
  const cabin = toCabinNumber(conflict.cabin_number);
  const checkIn = toDateKey(conflict.check_in_date) || toText(conflict.check_in_date);
  const checkOut = toDateKey(conflict.check_out_date) || toText(conflict.check_out_date);
  const who = guestName ? ` (${guestName})` : phone ? ` (tel. ${phone})` : '';
  return {
    message: `La Cabaña ${cabin} ya tiene una reserva del ${formatDateAR(checkIn)} al ${formatDateAR(checkOut)}${who}.`,
    code: 'OVERLAP',
    conflict: {
      id: toText(conflict.id),
      guest_name: guestName,
      check_in_date: checkIn,
      check_out_date: checkOut,
      cabin_number: cabin,
    },
  };
}

/**
 * Normaliza una fila de la hoja Huespedes al formato que devuelve la API. `payments` son los cobros
 * posteriores a la seña: el saldo es el total menos la seña y menos esos cobros.
 */
export function computeBalances(guest, payments = []) {
  const totalARS = parseAmount(guest.total_amount_ars);
  const depositARS = parseAmount(guest.deposit_ars);
  const totalUSD = parseAmount(guest.total_amount_usd);
  const depositUSD = parseAmount(guest.deposit_usd);
  const checkIn = readDate(guest.check_in_date);
  const checkOut = readDate(guest.check_out_date);
  const nights = computeNights(toDateKey(checkIn), toDateKey(checkOut));
  const paidLater = payments.reduce((sum, payment) => sum + payment.amount_ars, 0);
  const paidARS = roundCents(depositARS + paidLater);
  const balanceARS = roundCents(totalARS - paidARS);
  return {
    ...guest,
    id: toText(guest.id),
    guest_name: toText(guest.guest_name),
    source: normalizeSource(guest.source) ?? '',
    exchange_rate: parseAmount(guest.exchange_rate),
    commission_percent: isBlank(guest.commission_percent) ? null : parseAmount(guest.commission_percent),
    cancelled_at: readDate(guest.cancelled_at),
    retained_ars: parseAmount(guest.retained_ars),
    payments,
    paid_ars: paidARS,
    check_in_date: checkIn,
    check_out_date: checkOut,
    phone_number: guest.phone_number === undefined || guest.phone_number === null ? '' : String(guest.phone_number),
    comments: guest.comments === undefined || guest.comments === null ? '' : String(guest.comments),
    total_amount_ars: totalARS,
    total_amount_usd: totalUSD,
    deposit_ars: depositARS,
    deposit_usd: depositUSD,
    balance_ars: balanceARS,
    // Los cobros se registran en pesos: el saldo en dólares es la parte del total que falta cobrar
    balance_usd: paidLater === 0 ? totalUSD - depositUSD : totalARS > 0 ? roundCents((totalUSD * balanceARS) / totalARS) : 0,
    num_guests: parseInt(guest.num_guests, 10) || 0,
    num_nights: nights !== null && nights > 0 ? nights : parseInt(guest.num_nights, 10) || 0,
    cabin_number: toCabinNumber(guest.cabin_number),
    created_at: toText(guest.created_at),
    updated_at: toText(guest.updated_at),
  };
}

// ── Cobros ──────────────────────────────────────────────────────────────────

export const PAYMENT_METHODS = ['', 'Efectivo', 'Transferencia', 'Mercado Pago', 'Plataforma', 'Otro'];

/** Diferencia que se tolera al comparar montos (redondeo de centavos) */
const CENT = 0.01;

/** Valida el cuerpo de POST /api/guests/:id/payments contra el saldo de la reserva. */
export function normalizePaymentInput(body, guest) {
  const input = body && typeof body === 'object' ? body : {};
  const date = toText(input.payment_date);
  if (!isValidDateString(date)) return { error: 'La fecha del cobro no es válida.' };
  const amount = roundCents(toNumberStrict(input.amount_ars));
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'El monto del cobro tiene que ser mayor a 0.' };
  if (isCancelled(guest)) return { error: 'La reserva está cancelada: no se pueden registrar cobros.' };
  if (amount > guest.balance_ars + CENT) {
    return {
      error: guest.balance_ars > 0
        ? `El cobro no puede superar el saldo de la reserva ($${guest.balance_ars.toLocaleString('es-AR')}).`
        : 'La reserva ya está cobrada por completo.',
    };
  }
  const method = toText(input.method);
  if (!PAYMENT_METHODS.includes(method)) return { error: 'La forma de pago no es válida.' };
  return { value: { payment_date: date, amount_ars: amount, method, note: toText(input.note) } };
}

/** Normaliza una fila de la hoja Pagos. */
export function parsePayment(row) {
  return {
    ...row,
    id: toText(row.id),
    guest_id: toText(row.guest_id),
    payment_date: readDate(row.payment_date),
    amount_ars: parseAmount(row.amount_ars),
    method: toText(row.method),
    note: toText(row.note),
    created_at: toText(row.created_at),
  };
}

/** Cobros agrupados por reserva, del más viejo al más nuevo: Map id de reserva → cobros. */
export function groupPayments(rows) {
  const groups = new Map();
  for (const payment of (rows || []).map(parsePayment)) {
    if (!groups.has(payment.guest_id)) groups.set(payment.guest_id, []);
    groups.get(payment.guest_id).push(payment);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.payment_date.localeCompare(b.payment_date) || a.created_at.localeCompare(b.created_at));
  }
  return groups;
}

/** Al bajar el total o subir la seña, lo ya cobrado no puede quedar por encima del total. */
export function checkPaidWithinTotal(value, payments) {
  const later = payments.reduce((sum, payment) => sum + payment.amount_ars, 0);
  if (later === 0 || value.deposit_ars + later <= value.total_amount_ars + CENT) return null;
  return `La reserva ya tiene $${later.toLocaleString('es-AR')} cobrados además de la seña: el total no puede ser menor que lo cobrado. Si un cobro está mal, eliminalo primero.`;
}

/** Cuánto de lo cobrado queda para el dueño al cancelar. Devuelve { value } o { error }. */
export function normalizeRetained(raw, guest) {
  const { value, error } = readNonNegativeNumber(raw, 'El monto que te queda');
  if (error) return { error };
  if (value > guest.paid_ars + CENT) return { error: 'No te puede quedar más de lo que se cobró.' };
  return { value: roundCents(value) };
}

// ── Gastos ──────────────────────────────────────────────────────────────────

/** Lo que se escribe en la columna `recurring` de los gastos que se repiten todos los meses */
const RECURRING_MONTHLY = 'mensual';

/** Valida y normaliza el cuerpo de POST/PUT /api/expenses. Devuelve { value } o { error }. */
export function normalizeExpenseInput(body) {
  const input = body && typeof body === 'object' ? body : {};

  const expenseDate = toText(input.expense_date);
  if (!isValidDateString(expenseDate)) {
    return { error: 'La fecha del gasto no es válida (tiene que ser una fecha real con formato AAAA-MM-DD).' };
  }

  const category = toText(input.category);
  if (!category) {
    return { error: 'La categoría del gasto es obligatoria.' };
  }

  const amounts = {};
  const amountFields = [
    ['amount_ars', 'El monto en ARS'],
    ['amount_usd', 'El monto en USD'],
    ['exchange_rate', 'El tipo de cambio'],
  ];
  for (const [field, label] of amountFields) {
    const result = readNonNegativeNumber(input[field], label);
    if (result.error) return { error: result.error };
    amounts[field] = result.value;
  }

  const cabin = isBlank(input.cabin_number) ? null : toNumberStrict(input.cabin_number);
  if (cabin !== null && !CABINS.includes(cabin)) {
    return { error: `La cabaña del gasto tiene que ser ${CABINS.join(' o ')}, o quedar vacía si es de las dos.` };
  }

  return {
    value: {
      expense_date: expenseDate,
      category,
      amount_usd: amounts.amount_usd,
      amount_ars: amounts.amount_ars,
      exchange_rate: amounts.exchange_rate,
      description: isBlank(input.description) ? '' : String(input.description).trim(),
      cabin_number: cabin,
      recurring: input.recurring === true ? RECURRING_MONTHLY : '',
    },
  };
}

/** Normaliza una fila de la hoja Gastos al formato que devuelve la API. */
export function parseExpense(row) {
  return {
    ...row,
    id: toText(row.id),
    expense_date: readDate(row.expense_date),
    category: row.category === undefined || row.category === null ? '' : String(row.category),
    description: row.description === undefined || row.description === null ? '' : String(row.description),
    amount_ars: parseAmount(row.amount_ars),
    amount_usd: parseAmount(row.amount_usd),
    exchange_rate: parseAmount(row.exchange_rate),
    cabin_number: CABINS.includes(Number(row.cabin_number)) ? Number(row.cabin_number) : null,
    recurring: toText(row.recurring).toLowerCase() === RECURRING_MONTHLY,
    created_at: toText(row.created_at),
  };
}

// ── Recibos ─────────────────────────────────────────────────────────────────

// Número con el que arranca la numeración mientras no haya ningún recibo cargado: cuando se armó
// esta sección, el dueño estaba en el N° 0053. Se puede cambiar con RECEIPT_START_NUMBER.
export const FIRST_RECEIPT_NUMBER = 53;

/** Primer número de recibo: RECEIPT_START_NUMBER si es un entero positivo; si no, FIRST_RECEIPT_NUMBER. */
export function getReceiptStartNumber(raw = process.env.RECEIPT_START_NUMBER) {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : FIRST_RECEIPT_NUMBER;
}

/**
 * Número de recibo (entero ≥ 1) a partir de un number o de un string de dígitos ('0053' → 53).
 * Cualquier otra cosa (0, negativos, decimales, '12abc', null) → NaN.
 */
export function toReceiptNumber(raw) {
  let value = NaN;
  if (typeof raw === 'number') {
    value = raw;
  } else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    value = Number(raw.trim());
  }
  return Number.isSafeInteger(value) && value >= 1 ? value : NaN;
}

/** 53 → '0053' (como figura en el recibo; los números de más de 4 dígitos no se recortan). */
export function formatReceiptNumber(number) {
  return String(number).padStart(4, '0');
}

/**
 * Valida y normaliza el cuerpo de POST/PUT /api/receipts. Devuelve { value } o { error }.
 * `number` es opcional (salvo con `requireNumber`): si no viene, no forma parte del resultado,
 * para que la ruta asigne el próximo número (POST) o conserve el que ya tiene el recibo (PUT).
 */
export function normalizeReceiptInput(body, { requireNumber = false } = {}) {
  const input = body && typeof body === 'object' ? body : {};

  const receiptDate = toText(input.receipt_date);
  if (!isValidDateString(receiptDate)) {
    return { error: 'La fecha del recibo no es válida (tiene que ser una fecha real con formato AAAA-MM-DD).' };
  }

  const guestName = toText(input.guest_name);
  if (!guestName) {
    return { error: 'El nombre del huésped es obligatorio.' };
  }

  const amount = toNumberStrict(input.amount_ars);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { error: 'El monto del recibo tiene que ser un número mayor a 0.' };
  }

  const concept = toText(input.concept);
  if (!concept) {
    return { error: 'El concepto del recibo es obligatorio.' };
  }

  let number;
  if (isBlank(input.number)) {
    if (requireNumber) return { error: 'El número de recibo es obligatorio.' };
  } else {
    number = toReceiptNumber(input.number);
    if (Number.isNaN(number)) {
      return { error: 'El número de recibo tiene que ser un número entero mayor o igual a 1.' };
    }
  }

  if (!isBlank(input.guest_id) && typeof input.guest_id !== 'string') {
    return { error: 'La reserva vinculada al recibo no es válida.' };
  }

  return {
    value: {
      ...(number === undefined ? {} : { number }),
      receipt_date: receiptDate,
      guest_name: guestName,
      amount_ars: amount,
      concept,
      detail: toText(input.detail),
      holder_name: toText(input.holder_name),
      holder_phone: toText(input.holder_phone),
      holder_address: toText(input.holder_address),
      guest_id: toText(input.guest_id),
    },
  };
}

/** Normaliza una fila de la hoja Recibos al formato que devuelve la API (número entero, textos '' si faltan). */
export function parseReceipt(row) {
  const number = toReceiptNumber(row.number);
  return {
    ...row,
    id: toText(row.id),
    number: Number.isNaN(number) ? 0 : number,
    receipt_date: readDate(row.receipt_date),
    guest_name: toText(row.guest_name),
    amount_ars: parseAmount(row.amount_ars),
    concept: toText(row.concept),
    detail: toText(row.detail),
    holder_name: toText(row.holder_name),
    holder_phone: toText(row.holder_phone),
    holder_address: toText(row.holder_address),
    guest_id: toText(row.guest_id),
    created_at: toText(row.created_at),
    updated_at: toText(row.updated_at),
  };
}

/** Del número más alto al más bajo (los recibos sin número válido quedan al final). Devuelve una copia. */
export function sortReceipts(receipts) {
  const numberOf = receipt => {
    const number = toReceiptNumber(receipt.number);
    return Number.isNaN(number) ? 0 : number;
  };
  return [...(receipts || [])].sort(
    (a, b) => numberOf(b) - numberOf(a) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
  );
}

/** El recibo con el número más alto (ignora los que no tienen un número válido); null si no hay ninguno. */
export function findLatestReceipt(receipts) {
  let latest = null;
  let max = 0;
  for (const receipt of receipts || []) {
    const number = toReceiptNumber(receipt?.number);
    if (number > max) {
      max = number;
      latest = receipt;
    }
  }
  return latest;
}

/** Próximo número de recibo: el más alto + 1, o `start` si todavía no hay ninguno válido. */
export function nextReceiptNumber(receipts, start = FIRST_RECEIPT_NUMBER) {
  const latest = findLatestReceipt(receipts);
  return latest ? toReceiptNumber(latest.number) + 1 : start;
}

/**
 * Primer recibo (en el orden de la hoja) con ese número. `excludeId` permite ignorar el propio
 * recibo al editarlo. Sirve tanto para detectar un número repetido antes de guardar como para decidir,
 * después de guardar, quién se queda con el número si dos pedidos lo tomaron a la vez: gana la fila
 * que quedó primero en la hoja (el orden real en que Google Sheets procesó los pedidos), así los dos
 * pedidos llegan a la misma conclusión aunque sus created_at no coincidan con ese orden.
 */
export function findReceiptByNumber(receipts, number, { excludeId } = {}) {
  return (
    (receipts || []).find(
      r => r && (excludeId === undefined || r.id !== excludeId) && toReceiptNumber(r.number) === number
    ) || null
  );
}

/** Cuerpo de la respuesta 409 para un número de recibo repetido. */
export function buildDuplicateReceiptResponse(number) {
  return {
    message: `Ya existe el recibo N° ${formatReceiptNumber(number)}.`,
    code: 'DUPLICATE_NUMBER',
  };
}

// ── Registro de usuarios ────────────────────────────────────────────────────

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** 'a@x.com, B@y.com' → ['a@x.com', 'b@y.com'] */
export function parseAllowedEmails(raw) {
  return String(raw || '')
    .split(',')
    .map(normalizeEmail)
    .filter(Boolean);
}

/**
 * El registro está permitido si todavía no hay ningún usuario (primera cuenta) o si el email
 * está en la lista ALLOWED_EMAILS.
 */
export function isRegistrationAllowed({ email, existingUserCount, allowedEmails }) {
  if (existingUserCount === 0) return true;
  const normalized = normalizeEmail(email);
  return Boolean(normalized) && (allowedEmails || []).includes(normalized);
}
