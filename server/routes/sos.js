const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/sos — список всех SOS-оповещений (диспетчер)
router.get('/', authMiddleware, dispatcherOnly, (req, res) => {
  const alerts = db.prepare(`
    SELECT s.*, u.display_name as driver_name
    FROM sos_alerts s
    LEFT JOIN users u ON u.id = s.driver_id
    ORDER BY s.created_at DESC
  `).all();
  res.json(alerts);
});

// GET /api/sos/active — активные (нерешённые) SOS
router.get('/active', authMiddleware, (req, res) => {
  const alerts = db.prepare(`
    SELECT s.*, u.display_name as driver_name
    FROM sos_alerts s
    LEFT JOIN users u ON u.id = s.driver_id
    WHERE s.status != 'resolved'
    ORDER BY s.created_at DESC
  `).all();
  res.json(alerts);
});

// POST /api/sos — водитель отправляет SOS
router.post('/', authMiddleware, (req, res) => {
  const { lat, lng, message } = req.body;

  const result = db.prepare(`
    INSERT INTO sos_alerts (driver_id, lat, lng, message, status)
    VALUES (?, ?, ?, ?, 'active')
  `).run(req.user.id, lat || null, lng || null, message || null);

  res.json({ id: result.lastInsertRowid, status: 'active' });
});

// PUT /api/sos/:id/acknowledge — диспетчер подтверждает получение SOS
router.put('/:id/acknowledge', authMiddleware, dispatcherOnly, (req, res) => {
  const alert = db.prepare('SELECT id, status FROM sos_alerts WHERE id = ?').get(req.params.id);
  if (!alert) return res.status(404).json({ error: 'SOS-оповещение не найдено' });
  if (alert.status !== 'active') return res.status(400).json({ error: 'Оповещение уже обработано' });

  db.prepare(`
    UPDATE sos_alerts SET status = 'acknowledged' WHERE id = ?
  `).run(req.params.id);
  res.json({ success: true, status: 'acknowledged' });
});

// PUT /api/sos/:id/resolve — диспетчер закрывает SOS
router.put('/:id/resolve', authMiddleware, dispatcherOnly, (req, res) => {
  const alert = db.prepare('SELECT id, status FROM sos_alerts WHERE id = ?').get(req.params.id);
  if (!alert) return res.status(404).json({ error: 'SOS-оповещение не найдено' });
  if (alert.status === 'resolved') return res.status(400).json({ error: 'Оповещение уже закрыто' });

  db.prepare(`
    UPDATE sos_alerts SET status = 'resolved', resolved_at = datetime('now','localtime') WHERE id = ?
  `).run(req.params.id);
  res.json({ success: true, status: 'resolved' });
});

module.exports = router;
