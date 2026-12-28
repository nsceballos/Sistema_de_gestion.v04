import { Router } from 'express';
import {
  SHEET_NAMES,
  getRows,
  getRowsOf,
  appendRow,
  appendRows,
  updateRowById,
  updateRowsById,
  deleteRowById,
  deleteRowsWhere,
} from '../sheets.js';
import { authenticateToken } from '../middleware/auth.js';
import { readDeletedRow, restoreRow } from '../restore.js';
import {
  normalizeGuestInput,
  normalizePaymentInput,
  normalizeRetained,
  omitAbsentFields,
  GUEST_FIELDS_KEPT_IF_ABSENT,
  checkPaidWithinTotal,
  findOverlap,
  buildOverlapResponse,
  computeBalances,
  groupPayments,
  isCancelled,
  isValidDateString,
} from '../validation.js';

const router = Router();
router.use(authenticateToken);

// Ordenar por check_in_date descendente (después de normalizar: las fechas ya son YYYY-MM-DD)
function sortByCheckIn(guests) {
  return guests.sort((a, b) => b.check_in_date.localeCompare(a.check_in_date));
}

/** Reservas con sus cobros: { rows (como están en la hoja), find(id) → reserva normalizada o null, all } */
async function loadGuests() {
  const [rows, paymentRows] = await getRowsOf([SHEET_NAMES.GUESTS, SHEET_NAMES.PAYMENTS]);
  const payments = groupPayments(paymentRows);
  const read = row => computeBalances(row, payments.get(String(row.id).trim()) ?? []);
  return {
    rows,
    all: () => rows.map(read),
    find: id => {
      const row = rows.find(r => r.id === id);
      return row ? read(row) : null;
    },
  };
}

/** Pasos secundarios: si fallan, lo principal ya quedó guardado y no se informa como error */
async function bestEffort(what, action) {
  try {
    await action();
  } catch (err) {
    console.error(`${what}:`, err);
  }
}

/** Fila de estado en la hoja Reservas */
const addStatusRow = (guestId, now, status = 'Confirmada') =>
  bestEffort(`No se pudo guardar el estado de la reserva ${guestId}`, () =>
    appendRow(SHEET_NAMES.RESERVATIONS, {
      id: crypto.randomUUID(),
      guest_id: guestId,
      status,
      notification_sent: 'false',
      created_at: now,
      updated_at: now,
    }));

const setStatus = (guestId, status, now) =>
  bestEffort(`No se pudo actualizar el estado de la reserva ${guestId}`, async () => {
    const rows = await getRows(SHEET_NAMES.RESERVATIONS);
    const own = rows.filter(r => r.guest_id === guestId);
    await updateRowsById(SHEET_NAMES.RESERVATIONS, new Map(own.map(r => [r.id, { status, updated_at: now }])));
  });

/** Deja en la hoja Huespedes el saldo al día, para quien mire la planilla. La app lo calcula siempre. */
const writeBalances = guests =>
  bestEffort('No se pudo actualizar el saldo en la planilla', () =>
    updateRowsById(
      SHEET_NAMES.GUESTS,
      new Map(guests.map(g => [g.id, { balance_ars: g.balance_ars, balance_usd: g.balance_usd }]))
    ));

const withPayments = (guest, payments) =>
  computeBalances(guest, groupPayments(payments.map(p => ({ ...p, guest_id: guest.id }))).get(guest.id) ?? []);

const notFound = res => res.status(404).json({ message: 'Reserva no encontrada' });

/** Envuelve una ruta: cualquier error inesperado responde 500 con un mensaje legible */
const route = (failure, handler) => async (req, res) => {
  try {
    return await handler(req, res);
  } catch (error) {
    console.error(`${failure}:`, error);
    return res.status(500).json({ message: failure });
  }
};

// GET /api/guests
router.get('/', route('Error al cargar las reservas', async (req, res) => {
  const guests = await loadGuests();
  return res.json(sortByCheckIn(guests.all()));
}));

// POST /api/guests
router.post('/', route('Error al registrar la reserva', async (req, res) => {
  const { error, value } = normalizeGuestInput(req.body);
  if (error) return res.status(400).json({ message: error });

  // Detectar reservas superpuestas en la misma cabaña
  const existing = await getRows(SHEET_NAMES.GUESTS);
  const conflict = findOverlap(value, existing);
  if (conflict && req.body?.allow_overlap !== true) {
    return res.status(409).json(buildOverlapResponse(conflict));
  }

  const now = new Date().toISOString();
  const newGuest = { id: crypto.randomUUID(), ...value, created_at: now, updated_at: now };
  await appendRow(SHEET_NAMES.GUESTS, newGuest);
  await addStatusRow(newGuest.id, now);
  return res.status(201).json(computeBalances(newGuest));
}));

// POST /api/guests/restore — "Deshacer" una eliminación (la reserva y sus cobros)
router.post('/restore', route('Error al recuperar la reserva', async (req, res) => {
  const row = readDeletedRow(req.body);
  const list = Array.isArray(req.body?.payments) ? req.body.payments : [];
  const payments = list.map(payment => readDeletedRow({ row: payment }));
  if (!row || payments.some(payment => !payment || payment.guest_id !== row.id)) {
    return res.status(400).json({ message: 'Los datos de la reserva a recuperar no son válidos' });
  }

  // Los cobros primero: si algo falla, "Reintentar" completa lo que falte sin duplicar nada
  if (payments.length > 0) {
    const present = new Set((await getRows(SHEET_NAMES.PAYMENTS)).map(p => p.id));
    await appendRows(SHEET_NAMES.PAYMENTS, payments.filter(p => !present.has(p.id)));
  }
  const { restored } = await restoreRow(SHEET_NAMES.GUESTS, row);
  if (restored) await addStatusRow(row.id, new Date().toISOString(), isCancelled(row) ? 'Cancelada' : 'Confirmada');
  return res.json(withPayments(row, payments));
}));

// POST /api/guests/settle { guest_ids } — marca como cobrado el saldo de reservas ya finalizadas,
// con la fecha de entrada de cada una
router.post('/settle', route('Error al registrar los cobros', async (req, res) => {
  const ids = new Set(Array.isArray(req.body?.guest_ids) ? req.body.guest_ids : []);
  const guests = (await loadGuests()).all().filter(
    g => ids.has(g.id) && !isCancelled(g) && g.balance_ars > 0 && isValidDateString(g.check_in_date)
  );
  const now = new Date().toISOString();
  const payments = guests.map(g => ({
    id: crypto.randomUUID(),
    guest_id: g.id,
    payment_date: g.check_in_date,
    amount_ars: g.balance_ars,
    method: '',
    note: 'Marcado como cobrado',
    created_at: now,
  }));
  await appendRows(SHEET_NAMES.PAYMENTS, payments);
  const settled = guests.map((g, i) => withPayments(g, [...g.payments, payments[i]]));
  await writeBalances(settled);
  return res.json({ guests: settled, payment_ids: payments.map(p => p.id) });
}));

// POST /api/guests/settle/undo { payment_ids }
router.post('/settle/undo', route('Error al deshacer los cobros', async (req, res) => {
  const ids = new Set(Array.isArray(req.body?.payment_ids) ? req.body.payment_ids : []);
  const removed = await deleteRowsWhere(SHEET_NAMES.PAYMENTS, p => ids.has(p.id));
  const affected = new Set(removed.map(p => p.guest_id));
  const guests = (await loadGuests()).all().filter(g => affected.has(g.id));
  await writeBalances(guests);
  return res.json({ guests });
}));

// PUT /api/guests/:id
router.put('/:id', route('Error al actualizar la reserva', async (req, res) => {
  const { id } = req.params;
  const { error, value } = normalizeGuestInput(req.body);
  if (error) return res.status(400).json({ message: error });

  const existing = await loadGuests();
  const guest = existing.find(id);
  if (!guest) return notFound(res);
  if (isCancelled(guest)) {
    return res.status(400).json({ message: 'La reserva está cancelada. Reactivala para poder editarla.' });
  }
  const overpaid = checkPaidWithinTotal(value, guest.payments);
  if (overpaid) return res.status(400).json({ message: overpaid });

  // Detectar superposición con OTRAS reservas de la misma cabaña
  const conflict = findOverlap(value, existing.rows, { excludeId: id });
  if (conflict && req.body?.allow_overlap !== true) {
    return res.status(409).json(buildOverlapResponse(conflict));
  }

  // El saldo descuenta también los cobros posteriores a la seña
  const { balance_ars, balance_usd } = computeBalances(value, guest.payments);
  // Si el cliente no manda nombre/canal/tipo de cambio, se conservan los valores guardados
  const changes = {
    ...omitAbsentFields(value, req.body, GUEST_FIELDS_KEPT_IF_ABSENT),
    balance_ars,
    balance_usd,
    updated_at: new Date().toISOString(),
  };

  const updated = await updateRowById(SHEET_NAMES.GUESTS, id, changes);
  if (!updated) return notFound(res);
  return res.json(computeBalances(updated, guest.payments));
}));

// DELETE /api/guests/:id — también borra su fila de estado y sus cobros
router.delete('/:id', route('Error al eliminar la reserva', async (req, res) => {
  const { id } = req.params;
  const row = await deleteRowById(SHEET_NAMES.GUESTS, id);
  if (!row) return notFound(res);

  let payments = [];
  await bestEffort(`No se pudieron borrar los cobros de la reserva ${id}`, async () => {
    payments = await deleteRowsWhere(SHEET_NAMES.PAYMENTS, p => p.guest_id === id);
  });
  await bestEffort(`No se pudo borrar el estado de la reserva ${id}`, () =>
    deleteRowsWhere(SHEET_NAMES.RESERVATIONS, r => r.guest_id === id));
  return res.json({ message: 'Reserva eliminada exitosamente', row, payments });
}));

// ── Cobros ────────────────────────────────────────────────────────────────

// POST /api/guests/:id/payments
router.post('/:id/payments', route('Error al registrar el cobro', async (req, res) => {
  const guest = (await loadGuests()).find(req.params.id);
  if (!guest) return notFound(res);
  const { error, value } = normalizePaymentInput(req.body, guest);
  if (error) return res.status(400).json({ message: error });

  const payment = { id: crypto.randomUUID(), guest_id: guest.id, ...value, created_at: new Date().toISOString() };
  await appendRow(SHEET_NAMES.PAYMENTS, payment);
  const updated = withPayments(guest, [...guest.payments, payment]);
  await writeBalances([updated]);
  return res.status(201).json({ guest: updated, payment });
}));

// DELETE /api/guests/:id/payments/:paymentId
router.delete('/:id/payments/:paymentId', route('Error al eliminar el cobro', async (req, res) => {
  const { id, paymentId } = req.params;
  const guest = (await loadGuests()).find(id);
  if (!guest) return notFound(res);
  if (isCancelled(guest)) {
    return res.status(400).json({ message: 'La reserva está cancelada. Reactivala para cambiar sus cobros.' });
  }
  const [row] = await deleteRowsWhere(SHEET_NAMES.PAYMENTS, p => p.id === paymentId && p.guest_id === id);
  if (!row) return res.status(404).json({ message: 'Cobro no encontrado' });
  const updated = withPayments(guest, guest.payments.filter(p => p.id !== paymentId));
  await writeBalances([updated]);
  return res.json({ guest: updated, row });
}));

// ── Cancelar / reactivar ──────────────────────────────────────────────────

// POST /api/guests/:id/cancel { retained_ars, cancelled_at }
router.post('/:id/cancel', route('Error al cancelar la reserva', async (req, res) => {
  const { id } = req.params;
  const guest = (await loadGuests()).find(id);
  if (!guest) return notFound(res);
  if (isCancelled(guest)) return res.json(guest);
  const { error, value: retained } = normalizeRetained(req.body?.retained_ars, guest);
  if (error) return res.status(400).json({ message: error });

  const now = new Date().toISOString();
  const date = isValidDateString(req.body?.cancelled_at) ? req.body.cancelled_at : now.slice(0, 10);
  const updated = await updateRowById(SHEET_NAMES.GUESTS, id, { cancelled_at: date, retained_ars: retained, updated_at: now });
  if (!updated) return notFound(res);
  if (!isCancelled(updated)) throw new Error('La hoja Huespedes no tiene la columna cancelled_at');
  await setStatus(id, 'Cancelada', now);
  return res.json(computeBalances(updated, guest.payments));
}));

// POST /api/guests/:id/reactivate { allow_overlap }
router.post('/:id/reactivate', route('Error al reactivar la reserva', async (req, res) => {
  const { id } = req.params;
  const existing = await loadGuests();
  const guest = existing.find(id);
  if (!guest) return notFound(res);
  // Las fechas quedaron libres: puede haber otra reserva en su lugar
  const conflict = findOverlap(guest, existing.rows, { excludeId: id });
  if (conflict && req.body?.allow_overlap !== true) {
    return res.status(409).json(buildOverlapResponse(conflict));
  }
  const now = new Date().toISOString();
  const updated = await updateRowById(SHEET_NAMES.GUESTS, id, { cancelled_at: '', retained_ars: '', updated_at: now });
  if (!updated) return notFound(res);
  await setStatus(id, 'Confirmada', now);
  return res.json(computeBalances(updated, guest.payments));
}));

export default router;
