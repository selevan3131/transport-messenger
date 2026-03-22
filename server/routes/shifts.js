const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/shifts — табель смен
router.get('/', authMiddleware, (req, res) => {
  const driverId = req.user.role === 'driver' ? req.user.id : req.query.driver_id;
  let sql, params;

  if (driverId) {
    sql = `SELECT s.*, u.display_name as driver_name FROM shifts s
      JOIN users u ON u.id = s.driver_id WHERE s.driver_id = ? ORDER BY s.start_time DESC LIMIT 50`;
    params = [parseInt(driverId)];
  } else {
    sql = `SELECT s.*, u.display_name as driver_name FROM shifts s
      JOIN users u ON u.id = s.driver_id ORDER BY s.start_time DESC LIMIT 100`;
    params = [];
  }
  res.json(db.prepare(sql).all(...params));
});

// GET /api/shifts/current — текущая смена водителя
router.get('/current', authMiddleware, (req, res) => {
  const shift = db.prepare(
    'SELECT * FROM shifts WHERE driver_id = ? AND end_time IS NULL ORDER BY start_time DESC LIMIT 1'
  ).get(req.user.id);
  res.json(shift || null);
});

// POST /api/shifts/start — начать смену
router.post('/start', authMiddleware, (req, res) => {
  // Проверяем что нет незакрытой смены
  const open = db.prepare('SELECT id FROM shifts WHERE driver_id = ? AND end_time IS NULL').get(req.user.id);
  if (open) return res.status(400).json({ error: 'У вас уже есть открытая смена' });

  const result = db.prepare('INSERT INTO shifts (driver_id) VALUES (?)').run(req.user.id);
  res.json({ id: result.lastInsertRowid, start_time: new Date().toLocaleString('ru-RU') });
});

// POST /api/shifts/end — закончить смену
router.post('/end', authMiddleware, (req, res) => {
  const shift = db.prepare('SELECT id FROM shifts WHERE driver_id = ? AND end_time IS NULL').get(req.user.id);
  if (!shift) return res.status(400).json({ error: 'Нет открытой смены' });

  db.prepare("UPDATE shifts SET end_time = datetime('now','localtime') WHERE id = ?").run(shift.id);
  res.json({ success: true });
});

module.exports = router;
