const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/breakdowns — список поломок
router.get('/', authMiddleware, (req, res) => {
  const { vehicle_id, status } = req.query;
  let sql = `SELECT b.*, v.plate_number, u.display_name as driver_name
    FROM breakdowns b
    LEFT JOIN vehicles v ON v.id = b.vehicle_id
    LEFT JOIN users u ON u.id = b.driver_id
    WHERE 1=1`;
  const params = [];

  if (vehicle_id) {
    sql += ' AND b.vehicle_id = ?';
    params.push(parseInt(vehicle_id));
  }
  if (status) {
    sql += ' AND b.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY b.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// GET /api/breakdowns/active — все нерешённые поломки
router.get('/active', authMiddleware, (req, res) => {
  const records = db.prepare(`
    SELECT b.*, v.plate_number, u.display_name as driver_name
    FROM breakdowns b
    LEFT JOIN vehicles v ON v.id = b.vehicle_id
    LEFT JOIN users u ON u.id = b.driver_id
    WHERE b.status != 'fixed'
    ORDER BY b.created_at DESC
  `).all();
  res.json(records);
});

// POST /api/breakdowns — водитель сообщает о поломке
router.post('/', authMiddleware, (req, res) => {
  const { vehicle_id, description, severity, photos, lat, lng } = req.body;
  if (!description) return res.status(400).json({ error: 'Укажите описание поломки' });

  const result = db.prepare(`
    INSERT INTO breakdowns (driver_id, vehicle_id, description, severity, photos, lat, lng)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    vehicle_id || null,
    description,
    severity || 'medium',
    photos ? JSON.stringify(photos) : null,
    lat || null,
    lng || null
  );

  res.json({ id: result.lastInsertRowid });
});

// PUT /api/breakdowns/:id/status — обновить статус поломки (диспетчер)
router.put('/:id/status', authMiddleware, dispatcherOnly, (req, res) => {
  const { status } = req.body;
  const validStatuses = ['reported', 'in_repair', 'fixed'];
  if (!validStatuses.includes(status)) return res.status(400).json({ error: 'Неверный статус' });

  const record = db.prepare('SELECT id FROM breakdowns WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Запись не найдена' });

  db.prepare("UPDATE breakdowns SET status = ? WHERE id = ?")
    .run(status, req.params.id);
  res.json({ success: true });
});

module.exports = router;
