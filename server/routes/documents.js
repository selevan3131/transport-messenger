const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/documents — документы (с поиском по архиву #38)
router.get('/', authMiddleware, (req, res) => {
  const driverId = req.user.role === 'driver' ? req.user.id : req.query.driver_id;
  const archived = req.query.archived === '1' ? 1 : 0;
  const search = req.query.search;
  let sql = `SELECT d.*, u.display_name as driver_name FROM documents d
    JOIN users u ON u.id = d.driver_id WHERE d.is_archived = ?`;
  const params = [archived];

  if (driverId) { sql += ' AND d.driver_id = ?'; params.push(parseInt(driverId)); }
  if (search) { sql += ' AND (d.doc_name LIKE ? OR d.doc_type LIKE ?)'; params.push('%' + search + '%', '%' + search + '%'); }
  sql += ' ORDER BY d.expires_at';
  res.json(db.prepare(sql).all(...params));
});

// GET /api/documents/expiring — истекающие (30 дней) (#34)
router.get('/expiring', authMiddleware, (req, res) => {
  const docs = db.prepare(`
    SELECT d.*, u.display_name as driver_name FROM documents d
    JOIN users u ON u.id = d.driver_id
    WHERE d.expires_at IS NOT NULL AND d.expires_at <= date('now', '+30 days', 'localtime') AND d.is_archived = 0
    ORDER BY d.expires_at
  `).all();
  res.json(docs);
});

// GET /api/documents/types
router.get('/types', (req, res) => {
  res.json({ license: 'Водительское удостоверение', sts: 'СТС', insurance: 'Страховка', medical: 'Мед. справка', contract: 'Договор', waybill: 'Путевой лист', act: 'Акт', other: 'Другое' });
});

// POST /api/documents
router.post('/', authMiddleware, (req, res) => {
  const { driver_id, doc_type, doc_name, file_path, expires_at } = req.body;
  const dId = req.user.role === 'driver' ? req.user.id : driver_id;
  if (!dId || !doc_type || !doc_name) return res.status(400).json({ error: 'Заполните обязательные поля' });
  const result = db.prepare('INSERT INTO documents (driver_id, doc_type, doc_name, file_path, expires_at) VALUES (?, ?, ?, ?, ?)').run(dId, doc_type, doc_name, file_path || null, expires_at || null);
  res.json({ id: result.lastInsertRowid });
});

// PUT /api/documents/:id/archive — архивировать (#38)
router.put('/:id/archive', authMiddleware, dispatcherOnly, (req, res) => {
  db.prepare('UPDATE documents SET is_archived = 1 WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// PUT /api/documents/:id/restore — восстановить из архива
router.put('/:id/restore', authMiddleware, dispatcherOnly, (req, res) => {
  db.prepare('UPDATE documents SET is_archived = 0 WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// DELETE /api/documents/:id
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  db.prepare('DELETE FROM documents WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
