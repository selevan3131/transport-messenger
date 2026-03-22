const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// POST /api/gps — обновить координаты
router.post('/', authMiddleware, (req, res) => {
  const { lat, lng, speed, heading } = req.body;
  if (lat == null || lng == null) return res.status(400).json({ error: 'Нет координат' });
  db.prepare('INSERT INTO gps_locations (driver_id, lat, lng, speed, heading) VALUES (?, ?, ?, ?, ?)').run(
    req.user.id, lat, lng, speed || null, heading || null
  );
  res.json({ success: true });
});

// GET /api/gps/latest — последние координаты всех водителей
router.get('/latest', authMiddleware, dispatcherOnly, (req, res) => {
  const locations = db.prepare(`
    SELECT g.*, u.display_name as driver_name, u.is_online FROM gps_locations g
    JOIN users u ON u.id = g.driver_id
    WHERE g.id IN (SELECT MAX(id) FROM gps_locations GROUP BY driver_id)
    ORDER BY g.created_at DESC
  `).all();
  res.json(locations);
});

// GET /api/gps/track/:driverId — трек за период (#21, #25)
router.get('/track/:driverId', authMiddleware, dispatcherOnly, (req, res) => {
  const from = req.query.from || new Date(Date.now() - 86400000).toISOString();
  const to = req.query.to || new Date().toISOString();
  const track = db.prepare(
    'SELECT lat, lng, speed, heading, created_at FROM gps_locations WHERE driver_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at'
  ).all(req.params.driverId, from, to);
  res.json(track);
});

// GET /api/gps/distance/:driverId — расстояние за период (#24)
router.get('/distance/:driverId', authMiddleware, (req, res) => {
  const from = req.query.from || new Date(Date.now() - 86400000).toISOString();
  const to = req.query.to || new Date().toISOString();
  const points = db.prepare(
    'SELECT lat, lng FROM gps_locations WHERE driver_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at'
  ).all(req.params.driverId, from, to);

  let totalKm = 0;
  for (let i = 1; i < points.length; i++) {
    totalKm += haversine(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
  }
  res.json({ distance_km: parseFloat(totalKm.toFixed(2)), points_count: points.length });
});

// GET /api/gps/speed-history/:driverId — история скорости (#26)
router.get('/speed-history/:driverId', authMiddleware, (req, res) => {
  const from = req.query.from || new Date(Date.now() - 86400000).toISOString();
  const data = db.prepare(
    'SELECT speed, created_at FROM gps_locations WHERE driver_id = ? AND created_at >= ? AND speed IS NOT NULL ORDER BY created_at'
  ).all(req.params.driverId, from);
  const maxSpeed = data.length > 0 ? Math.max(...data.map(d => d.speed)) : 0;
  const avgSpeed = data.length > 0 ? data.reduce((s, d) => s + d.speed, 0) / data.length : 0;
  res.json({ points: data, max_speed: maxSpeed, avg_speed: parseFloat(avgSpeed.toFixed(1)) });
});

// Формула Гаверсинуса
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

module.exports = router;
