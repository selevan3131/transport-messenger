const express = require('express');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// GET /api/mileage — список записей пробега
router.get('/', authMiddleware, (req, res) => {
  const driverId = req.query.driver_id;
  let sql = `SELECT m.*, u.display_name as driver_name
    FROM mileage_records m
    LEFT JOIN users u ON u.id = m.driver_id WHERE 1=1`;
  const params = [];

  if (driverId) {
    sql += ' AND m.driver_id = ?';
    params.push(parseInt(driverId));
  }
  sql += ' ORDER BY m.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// GET /api/mileage/stats — суммарный пробег по водителям за период
router.get('/stats', authMiddleware, (req, res) => {
  const { from, to } = req.query;
  let sql = `SELECT m.driver_id, u.display_name as driver_name,
    COALESCE(SUM(m.distance), 0) as total_km
    FROM mileage_records m
    LEFT JOIN users u ON u.id = m.driver_id WHERE 1=1`;
  const params = [];

  if (from && to) {
    sql += ' AND m.created_at >= ? AND m.created_at <= ?';
    params.push(from, to);
  }
  sql += ' GROUP BY m.driver_id ORDER BY total_km DESC';

  res.json(db.prepare(sql).all(...params));
});

// GET /api/mileage/gps-calc/:driverId — расчёт пробега по GPS-точкам (формула Гаверсинуса)
router.get('/gps-calc/:driverId', authMiddleware, (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Укажите период (from, to)' });

  // Получаем GPS-точки за период, отсортированные по времени
  const points = db.prepare(`
    SELECT lat, lng, created_at FROM gps_locations
    WHERE driver_id = ? AND created_at >= ? AND created_at <= ?
    ORDER BY created_at ASC
  `).all(req.params.driverId, from, to);

  if (points.length < 2) {
    return res.json({ driver_id: parseInt(req.params.driverId), distance: 0, points_count: points.length });
  }

  // Формула Гаверсинуса для расчёта расстояния между двумя GPS-координатами
  function haversine(lat1, lng1, lat2, lng2) {
    const R = 6371; // Радиус Земли в км
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Суммируем расстояния между последовательными точками
  let totalDistance = 0;
  for (let i = 1; i < points.length; i++) {
    totalDistance += haversine(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
  }

  res.json({
    driver_id: parseInt(req.params.driverId),
    distance: Math.round(totalDistance * 100) / 100,
    points_count: points.length
  });
});

// POST /api/mileage — создать запись пробега вручную
router.post('/', authMiddleware, (req, res) => {
  const { vehicle_id, distance, odometer_start, odometer_end, note } = req.body;
  if (!distance) return res.status(400).json({ error: 'Укажите пробег в км' });

  const driverId = req.user.role === 'driver' ? req.user.id : req.body.driver_id;
  if (!driverId) return res.status(400).json({ error: 'Укажите водителя' });

  const result = db.prepare(`
    INSERT INTO mileage_records (driver_id, vehicle_id, distance, odometer_start, odometer_end, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(driverId, vehicle_id || null, distance, odometer_start || null, odometer_end || null, note || null);

  res.json({ id: result.lastInsertRowid });
});

module.exports = router;
