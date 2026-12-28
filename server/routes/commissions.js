import { Router } from 'express';
import { SHEET_NAMES, getRows, appendRow, updateRowById } from '../sheets.js';
import { authenticateToken } from '../middleware/auth.js';
import { DEFAULT_COMMISSIONS, readCommissions, readPercent } from '../validation.js';

const router = Router();
router.use(authenticateToken);

// GET /api/commissions — [{ id: 'Booking', percent: 15 }]
router.get('/', async (req, res) => {
  try {
    return res.json(readCommissions(await getRows(SHEET_NAMES.COMMISSIONS)));
  } catch (error) {
    console.error('Error al obtener comisiones:', error);
    return res.status(500).json({ message: 'Error al cargar las comisiones' });
  }
});

// PUT /api/commissions/:source { percent }
router.put('/:source', async (req, res) => {
  try {
    const { source } = req.params;
    if (!Object.hasOwn(DEFAULT_COMMISSIONS, source)) return res.status(404).json({ message: 'Canal desconocido' });
    const { value: percent, error } = readPercent(req.body?.percent);
    if (error || percent === null) return res.status(400).json({ message: error || 'Ingresá el porcentaje.' });

    const data = { percent, updated_at: new Date().toISOString() };
    const updated = await updateRowById(SHEET_NAMES.COMMISSIONS, source, data);
    if (!updated) await appendRow(SHEET_NAMES.COMMISSIONS, { id: source, ...data });
    return res.json({ id: source, percent });
  } catch (error) {
    console.error('Error al guardar comisión:', error);
    return res.status(500).json({ message: 'Error al guardar la comisión' });
  }
});

export default router;
