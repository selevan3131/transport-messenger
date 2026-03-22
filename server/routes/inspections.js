const express = require('express');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// GET /api/inspections — список осмотров
router.get('/', authMiddleware, (req, res) => {
  const driverId = req.query.driver_id;
  let sql = `SELECT i.*, u.display_name as driver_name
    FROM inspections i
    LEFT JOIN users u ON u.id = i.driver_id WHERE 1=1`;
  const params = [];

  if (driverId) {
    sql += ' AND i.driver_id = ?';
    params.push(parseInt(driverId));
  }
  sql += ' ORDER BY i.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// GET /api/inspections/today — осмотры за сегодня
router.get('/today', authMiddleware, (req, res) => {
  const records = db.prepare(`
    SELECT i.*, u.display_name as driver_name
    FROM inspections i
    LEFT JOIN users u ON u.id = i.driver_id
    WHERE date(i.created_at) = date('now','localtime')
    ORDER BY i.created_at DESC
  `).all();
  res.json(records);
});

// GET /api/inspections/latest/:driverId — последний осмотр водителя
router.get('/latest/:driverId', authMiddleware, (req, res) => {
  const record = db.prepare(`
    SELECT i.*, u.display_name as driver_name
    FROM inspections i
    LEFT JOIN users u ON u.id = i.driver_id
    WHERE i.driver_id = ?
    ORDER BY i.created_at DESC LIMIT 1
  `).get(req.params.driverId);

  if (!record) return res.status(404).json({ error: 'Осмотры не найдены' });
  res.json(record);
});

// POST /api/inspections — водитель отправляет предрейсовый осмотр
router.post('/', authMiddleware, (req, res) => {
  const { vehicle_id, checklist, photos, odometer, result, notes } = req.body;
  if (!checklist || !result) return res.status(400).json({ error: 'Укажите чек-лист и результат осмотра' });

  const insertResult = db.prepare(`
    INSERT INTO inspections (driver_id, vehicle_id, checklist, photos, odometer, result, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user.id,
    vehicle_id || null,
    typeof checklist === 'string' ? checklist : JSON.stringify(checklist),
    photos ? (typeof photos === 'string' ? photos : JSON.stringify(photos)) : null,
    odometer || null,
    result,
    notes || null
  );

  res.json({ id: insertResult.lastInsertRowid });
});

module.exports = router;
