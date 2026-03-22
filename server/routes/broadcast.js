const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/broadcast — последние рассылки
router.get('/', authMiddleware, (req, res) => {
  const broadcasts = db.prepare(`
    SELECT b.*, u.display_name as sender_name FROM broadcasts b
    JOIN users u ON u.id = b.sender_id
    ORDER BY b.created_at DESC LIMIT 50
  `).all();
  res.json(broadcasts);
});

// POST /api/broadcast — отправить рассылку всем водителям
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Введите текст' });

  const result = db.prepare('INSERT INTO broadcasts (sender_id, text) VALUES (?, ?)').run(req.user.id, text);
  res.json({ id: result.lastInsertRowid, text, created_at: new Date().toLocaleString('ru-RU') });
});

module.exports = router;
