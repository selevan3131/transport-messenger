const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/vehicles — список всех ТС с назначенным водителем
router.get('/', authMiddleware, (req, res) => {
  const vehicles = db.prepare(`
    SELECT v.*, u.display_name as driver_name
    FROM vehicles v
    LEFT JOIN users u ON u.id = v.assigned_driver_id
    ORDER BY v.created_at DESC
  `).all();
  res.json(vehicles);
});

// POST /api/vehicles — создать ТС (диспетчер)
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { plate_number, brand, model, year, vin } = req.body;
  if (!plate_number) return res.status(400).json({ error: 'Укажите гос. номер' });

  const existing = db.prepare('SELECT id FROM vehicles WHERE plate_number = ?').get(plate_number);
  if (existing) return res.status(409).json({ error: 'ТС с таким номером уже существует' });

  const result = db.prepare(
    'INSERT INTO vehicles (plate_number, brand, model, year, vin) VALUES (?, ?, ?, ?, ?)'
  ).run(plate_number, brand || null, model || null, year || null, vin || null);

  res.json({ id: result.lastInsertRowid });
});

// PUT /api/vehicles/:id — обновить ТС
router.put('/:id', authMiddleware, (req, res) => {
  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(req.params.id);
  if (!vehicle) return res.status(404).json({ error: 'ТС не найдено' });

  const { plate_number, brand, model, year, vin } = req.body;
  db.prepare(`
    UPDATE vehicles SET plate_number = ?, brand = ?, model = ?, year = ?, vin = ?
    WHERE id = ?
  `).run(
    plate_number || vehicle.plate_number,
    brand || vehicle.brand,
    model || vehicle.model,
    year || vehicle.year,
    vin || vehicle.vin,
    req.params.id
  );
  res.json({ success: true });
});

// DELETE /api/vehicles/:id — удалить ТС (диспетчер)
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const vehicle = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(req.params.id);
  if (!vehicle) return res.status(404).json({ error: 'ТС не найдено' });

  db.prepare('DELETE FROM vehicles WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// PUT /api/vehicles/:id/assign — назначить водителя на ТС
router.put('/:id/assign', authMiddleware, (req, res) => {
  const { driver_id } = req.body;
  const vehicle = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(req.params.id);
  if (!vehicle) return res.status(404).json({ error: 'ТС не найдено' });

  if (driver_id) {
    const driver = db.prepare('SELECT id FROM users WHERE id = ? AND role = ?').get(driver_id, 'driver');
    if (!driver) return res.status(404).json({ error: 'Водитель не найден' });
  }

  db.prepare("UPDATE vehicles SET assigned_driver_id = ? WHERE id = ?")
    .run(driver_id || null, req.params.id);
  res.json({ success: true });
});

// GET /api/vehicles/:id/maintenance — история ТО для ТС
router.get('/:id/maintenance', authMiddleware, (req, res) => {
  const records = db.prepare(
    'SELECT * FROM maintenance WHERE vehicle_id = ? ORDER BY created_at DESC'
  ).all(req.params.id);
  res.json(records);
});

// GET /api/vehicles/:id/breakdowns — поломки для ТС
router.get('/:id/breakdowns', authMiddleware, (req, res) => {
  const records = db.prepare(
    'SELECT * FROM breakdowns WHERE vehicle_id = ? ORDER BY created_at DESC'
  ).all(req.params.id);
  res.json(records);
});

module.exports = router;
