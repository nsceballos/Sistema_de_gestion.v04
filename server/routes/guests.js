import { Router } from 'express';
import { SHEET_NAMES, getRows, appendRow, updateRowById, deleteRowById } from '../sheets.js';
import { authenticateToken } from '../middleware/auth.js';
import { readDeletedRow, restoreRow } from '../restore.js';
import {
  normalizeGuestInput,
  omitAbsentFields,
  GUEST_FIELDS_KEPT_IF_ABSENT,
  findOverlap,
  buildOverlapResponse,
  computeBalances,
} from '../validation.js';

const router = Router();
router.use(authenticateToken);

// Ordenar por check_in_date descendente (después de normalizar: las fechas ya son YYYY-MM-DD)
function sortByCheckIn(guests) {
  return guests.sort((a, b) => b.check_in_date.localeCompare(a.check_in_date));
}

/**
 * Fila de estado en la hoja Reservas. Si falla (p. ej. un error momentáneo de Google), la reserva
 * ya quedó guardada: no se informa como error, para que no se cargue dos veces.
 */
async function addStatusRow(guestId, now) {
  try {
    await appendRow(SHEET_NAMES.RESERVATIONS, {
      id: crypto.randomUUID(),
      guest_id: guestId,
      status: 'Confirmada',
      notification_sent: 'false',
      created_at: now,
      updated_at: now,
    });
  } catch (statusError) {
    console.error(`No se pudo guardar el estado de la reserva ${guestId}:`, statusError);
  }
}

// GET /api/guests
router.get('/', async (req, res) => {
  try {
    const rows = await getRows(SHEET_NAMES.GUESTS);
    const guests = sortByCheckIn(rows.map(computeBalances));
    return res.json(guests);
  } catch (error) {
    console.error('Error al obtener huéspedes:', error);
    return res.status(500).json({ message: 'Error al cargar las reservas' });
  }
});

// POST /api/guests
router.post('/', async (req, res) => {
  try {
    const { error, value } = normalizeGuestInput(req.body);
    if (error) return res.status(400).json({ message: error });

    // Detectar reservas superpuestas en la misma cabaña
    const existing = await getRows(SHEET_NAMES.GUESTS);
    const conflict = findOverlap(value, existing);
    if (conflict && req.body?.allow_overlap !== true) {
      return res.status(409).json(buildOverlapResponse(conflict));
    }

    const now = new Date().toISOString();
    const guestId = crypto.randomUUID();
    const newGuest = {
      id: guestId,
      ...value,
      created_at: now,
      updated_at: now,
    };

    await appendRow(SHEET_NAMES.GUESTS, newGuest);

    await addStatusRow(guestId, now);

    return res.status(201).json(computeBalances(newGuest));
  } catch (error) {
    console.error('Error al crear huésped:', error);
    return res.status(500).json({ message: 'Error al registrar la reserva' });
  }
});

// POST /api/guests/restore — "Deshacer" una eliminación
router.post('/restore', async (req, res) => {
  try {
    const row = readDeletedRow(req.body);
    if (!row) return res.status(400).json({ message: 'Los datos de la reserva a recuperar no son válidos' });

    const { restored } = await restoreRow(SHEET_NAMES.GUESTS, row);
    if (restored) await addStatusRow(row.id, new Date().toISOString());
    return res.json(computeBalances(row));
  } catch (error) {
    console.error('Error al recuperar reserva:', error);
    return res.status(500).json({ message: 'Error al recuperar la reserva' });
  }
});

// PUT /api/guests/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { error, value } = normalizeGuestInput(req.body);
    if (error) return res.status(400).json({ message: error });

    const existing = await getRows(SHEET_NAMES.GUESTS);
    if (!existing.some(g => g.id === id)) {
      return res.status(404).json({ message: 'Reserva no encontrada' });
    }

    // Detectar superposición con OTRAS reservas de la misma cabaña
    const conflict = findOverlap(value, existing, { excludeId: id });
    if (conflict && req.body?.allow_overlap !== true) {
      return res.status(409).json(buildOverlapResponse(conflict));
    }

    // Si el cliente no manda nombre/canal/tipo de cambio, se conservan los valores guardados
    const changes = {
      ...omitAbsentFields(value, req.body, GUEST_FIELDS_KEPT_IF_ABSENT),
      updated_at: new Date().toISOString(),
    };

    const updated = await updateRowById(SHEET_NAMES.GUESTS, id, changes);
    if (!updated) {
      return res.status(404).json({ message: 'Reserva no encontrada' });
    }
    return res.json(computeBalances(updated));
  } catch (error) {
    console.error('Error al actualizar huésped:', error);
    return res.status(500).json({ message: 'Error al actualizar la reserva' });
  }
});

// DELETE /api/guests/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Delete associated reservations first
    const reservations = await getRows(SHEET_NAMES.RESERVATIONS);
    const relatedReservations = reservations.filter(r => r.guest_id === id);
    for (const reservation of relatedReservations) {
      await deleteRowById(SHEET_NAMES.RESERVATIONS, reservation.id);
    }

    const row = await deleteRowById(SHEET_NAMES.GUESTS, id);
    if (!row) {
      return res.status(404).json({ message: 'Reserva no encontrada' });
    }
    return res.json({ message: 'Reserva eliminada exitosamente', row });
  } catch (error) {
    console.error('Error al eliminar huésped:', error);
    return res.status(500).json({ message: 'Error al eliminar la reserva' });
  }
});

export default router;
