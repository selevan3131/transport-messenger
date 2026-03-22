const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/templates — список шаблонов сообщений
router.get('/', authMiddleware, (req, res) => {
  const role = req.query.role;
  let sql = 'SELECT * FROM message_templates WHERE 1=1';
  const params = [];

  if (role) {
    sql += ' AND role = ?';
    params.push(role);
  }
  sql += ' ORDER BY sort_order ASC, created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// POST /api/templates — создать шаблон (диспетчер)
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { text, category, role, sort_order } = req.body;
  if (!text) return res.status(400).json({ error: 'Укажите текст шаблона' });

  const result = db.prepare(
    'INSERT INTO message_templates (text, category, role, sort_order) VALUES (?, ?, ?, ?)'
  ).run(text, category || null, role || null, sort_order || 0);

  res.json({ id: result.lastInsertRowid });
});

// PUT /api/templates/:id — обновить шаблон
router.put('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const template = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(req.params.id);
  if (!template) return res.status(404).json({ error: 'Шаблон не найден' });

  const { text, category, sort_order } = req.body;
  db.prepare(`
    UPDATE message_templates SET text = ?, category = ?, sort_order = ?
    WHERE id = ?
  `).run(
    text || template.text,
    category ?? template.category,
    sort_order ?? template.sort_order,
    req.params.id
  );
  res.json({ success: true });
});

// DELETE /api/templates/:id — удалить шаблон (диспетчер)
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const template = db.prepare('SELECT id FROM message_templates WHERE id = ?').get(req.params.id);
  if (!template) return res.status(404).json({ error: 'Шаблон не найден' });

  db.prepare('DELETE FROM message_templates WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
