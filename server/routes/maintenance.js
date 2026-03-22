const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/maintenance — список записей ТО
router.get('/', authMiddleware, (req, res) => {
  const vehicleId = req.query.vehicle_id;
  let sql = `SELECT m.*, v.plate_number FROM maintenance m
    LEFT JOIN vehicles v ON v.id = m.vehicle_id WHERE 1=1`;
  const params = [];

  if (vehicleId) {
    sql += ' AND m.vehicle_id = ?';
    params.push(parseInt(vehicleId));
  }
  sql += ' ORDER BY m.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// GET /api/maintenance/upcoming — предстоящее ТО (30 дней или просроченное)
router.get('/upcoming', authMiddleware, (req, res) => {
  const records = db.prepare(`
    SELECT m.*, v.plate_number FROM maintenance m
    LEFT JOIN vehicles v ON v.id = m.vehicle_id
    WHERE (m.next_date IS NOT NULL AND m.next_date <= date('now', '+30 days', 'localtime'))
       OR (m.next_odometer IS NOT NULL AND v.odometer IS NOT NULL AND m.next_odometer <= v.odometer)
    ORDER BY m.next_date ASC
  `).all();
  res.json(records);
});

// POST /api/maintenance — создать запись ТО (диспетчер)
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { vehicle_id, type, description, cost, odometer, next_date, next_odometer } = req.body;
  if (!vehicle_id || !type) return res.status(400).json({ error: 'Укажите ТС и тип обслуживания' });

  const vehicle = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(vehicle_id);
  if (!vehicle) return res.status(404).json({ error: 'ТС не найдено' });

  const result = db.prepare(`
    INSERT INTO maintenance (vehicle_id, type, description, cost, odometer, next_date, next_odometer)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(vehicle_id, type, description || null, cost || null, odometer || null, next_date || null, next_odometer || null);

  res.json({ id: result.lastInsertRowid });
});

// DELETE /api/maintenance/:id — удалить запись ТО
router.delete('/:id', authMiddleware, (req, res) => {
  const record = db.prepare('SELECT id FROM maintenance WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Запись не найдена' });

  db.prepare('DELETE FROM maintenance WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
