const express = require('express');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// GET /api/fuel — записи о топливе
router.get('/', authMiddleware, (req, res) => {
  const driverId = req.user.role === 'driver' ? req.user.id : req.query.driver_id;
  let sql, params;
  if (driverId) {
    sql = `SELECT f.*, u.display_name as driver_name FROM fuel_records f
      JOIN users u ON u.id = f.driver_id WHERE f.driver_id = ? ORDER BY f.created_at DESC LIMIT 50`;
    params = [parseInt(driverId)];
  } else {
    sql = `SELECT f.*, u.display_name as driver_name FROM fuel_records f
      JOIN users u ON u.id = f.driver_id ORDER BY f.created_at DESC LIMIT 100`;
    params = [];
  }
  res.json(db.prepare(sql).all(...params));
});

// POST /api/fuel — добавить запись (с номером карты #30)
router.post('/', authMiddleware, (req, res) => {
  const { liters, cost, odometer, note, card_number } = req.body;
  if (!liters) return res.status(400).json({ error: 'Укажите количество литров' });
  const driverId = req.user.role === 'driver' ? req.user.id : req.body.driver_id;
  if (!driverId) return res.status(400).json({ error: 'Укажите водителя' });
  const result = db.prepare(
    'INSERT INTO fuel_records (driver_id, liters, cost, odometer, card_number, note) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(driverId, liters, cost || null, odometer || null, card_number || null, note || null);
  res.json({ id: result.lastInsertRowid });
});

// GET /api/fuel/stats — статистика
router.get('/stats', authMiddleware, (req, res) => {
  const driverId = req.query.driver_id;
  let sql = `SELECT driver_id, SUM(liters) as total_liters, SUM(cost) as total_cost, COUNT(*) as records FROM fuel_records`;
  const params = [];
  if (driverId) { sql += ' WHERE driver_id = ?'; params.push(parseInt(driverId)); }
  sql += ' GROUP BY driver_id';
  res.json(db.prepare(sql).all(...params));
});

// GET /api/fuel/consumption — расход на 100 км (#28)
router.get('/consumption', authMiddleware, (req, res) => {
  const driverId = req.query.driver_id;
  let sql = `SELECT driver_id, u.display_name as driver_name FROM fuel_records f
    JOIN users u ON u.id = f.driver_id WHERE f.odometer IS NOT NULL`;
  const params = [];
  if (driverId) { sql += ' AND f.driver_id = ?'; params.push(parseInt(driverId)); }
  sql += ' GROUP BY f.driver_id';

  const drivers = db.prepare(sql).all(...params);
  const result = drivers.map(d => {
    const records = db.prepare(
      'SELECT liters, odometer FROM fuel_records WHERE driver_id = ? AND odometer IS NOT NULL ORDER BY odometer ASC'
    ).all(d.driver_id);

    if (records.length < 2) return { ...d, consumption_per_100km: null, total_km: 0, total_liters: 0 };

    let totalLiters = 0;
    for (let i = 1; i < records.length; i++) totalLiters += records[i].liters;

    const totalKm = records[records.length - 1].odometer - records[0].odometer;
    const consumption = totalKm > 0 ? (totalLiters / totalKm * 100).toFixed(1) : null;

    return { ...d, consumption_per_100km: consumption ? parseFloat(consumption) : null, total_km: totalKm, total_liters: totalLiters };
  });
  res.json(result);
});

// GET /api/fuel/cards — уникальные номера карт (#30)
router.get('/cards', authMiddleware, (req, res) => {
  const cards = db.prepare("SELECT DISTINCT card_number FROM fuel_records WHERE card_number IS NOT NULL AND card_number != ''").all();
  res.json(cards.map(c => c.card_number));
});

module.exports = router;
