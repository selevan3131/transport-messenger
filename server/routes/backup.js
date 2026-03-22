const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();
const DB_PATH = path.join(__dirname, '..', 'db', 'messenger.db');
const BACKUPS_DIR = path.join(__dirname, '..', '..', 'backups');

// GET /api/backup — список бэкапов
router.get('/', authMiddleware, dispatcherOnly, (req, res) => {
  res.json(db.prepare('SELECT * FROM backup_log ORDER BY created_at DESC').all());
});

// POST /api/backup/create — создать бэкап
router.post('/create', authMiddleware, dispatcherOnly, (req, res) => {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(BACKUPS_DIR, `messenger_${timestamp}.db`);
    fs.copyFileSync(DB_PATH, backupPath);
    const stats = fs.statSync(backupPath);
    const result = db.prepare('INSERT INTO backup_log (file_path, size_bytes) VALUES (?, ?)').run(backupPath, stats.size);
    res.json({ id: result.lastInsertRowid, file_path: backupPath, size_bytes: stats.size });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка создания бэкапа', details: err.message });
  }
});

// DELETE /api/backup/:id
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const record = db.prepare('SELECT * FROM backup_log WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Бэкап не найден' });
  try { if (fs.existsSync(record.file_path)) fs.unlinkSync(record.file_path); } catch(e) {}
  db.prepare('DELETE FROM backup_log WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
