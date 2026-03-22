const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/tasks — список заданий (для диспетчера — все, для водителя — свои)
router.get('/', authMiddleware, (req, res) => {
  const status = req.query.status;
  const driverId = req.query.driverId || req.query.driver_id;

  let sql, params = [];

  if (req.user.role === 'dispatcher') {
    sql = `SELECT t.*, u.display_name as driver_name FROM tasks t
      JOIN users u ON u.id = t.driver_id WHERE 1=1`;
    if (driverId) { sql += ' AND t.driver_id = ?'; params.push(parseInt(driverId)); }
    if (status) { sql += ' AND t.status = ?'; params.push(status); }
    sql += ' ORDER BY t.created_at DESC';
  } else {
    sql = 'SELECT * FROM tasks WHERE driver_id = ?';
    params.push(req.user.id);
    if (status) { sql += ' AND status = ?'; params.push(status); }
    sql += ' ORDER BY created_at DESC';
  }
  res.json(db.prepare(sql).all(...params));
});

// POST /api/tasks — создать задание (диспетчер)
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { driver_id, title, description, route_from, route_to, cargo } = req.body;
  if (!driver_id || !title) return res.status(400).json({ error: 'Укажите водителя и название' });

  const result = db.prepare(
    'INSERT INTO tasks (driver_id, title, description, route_from, route_to, cargo) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(driver_id, title, description || null, route_from || null, route_to || null, cargo || null);

  res.json({ id: result.lastInsertRowid, status: 'new' });
});

// PUT /api/tasks/:id/status — сменить статус
router.put('/:id/status', authMiddleware, (req, res) => {
  const { status } = req.body;
  const validStatuses = ['accepted', 'in_progress', 'done', 'cancelled'];
  if (!validStatuses.includes(status)) return res.status(400).json({ error: 'Неверный статус' });

  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Задание не найдено' });

  // Водитель может менять только свои задания
  if (req.user.role === 'driver' && task.driver_id !== req.user.id) {
    return res.status(403).json({ error: 'Нет доступа' });
  }

  db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(status, req.params.id);
  res.json({ success: true });
});

// GET /api/tasks/:id/photos — фото к заданию
router.get('/:id/photos', authMiddleware, (req, res) => {
  const photos = db.prepare('SELECT * FROM task_photos WHERE task_id = ? ORDER BY created_at').all(req.params.id);
  res.json(photos);
});

// POST /api/tasks/:id/photos — добавить фото к заданию
router.post('/:id/photos', authMiddleware, (req, res) => {
  const { file_path, file_name, photo_type } = req.body;
  if (!file_path) return res.status(400).json({ error: 'Нет файла' });

  const result = db.prepare(
    'INSERT INTO task_photos (task_id, driver_id, file_path, file_name, photo_type) VALUES (?, ?, ?, ?, ?)'
  ).run(req.params.id, req.user.id, file_path, file_name || null, photo_type || 'other');

  res.json({ id: result.lastInsertRowid });
});

// GET /api/tasks/history — история выполненных рейсов
router.get('/history/completed', authMiddleware, (req, res) => {
  const from = req.query.from;
  const to = req.query.to;
  const driverId = req.query.driver_id;

  let sql = `SELECT t.*, u.display_name as driver_name FROM tasks t
    JOIN users u ON u.id = t.driver_id WHERE t.status = 'done'`;
  const params = [];

  if (req.user.role === 'driver') {
    sql += ' AND t.driver_id = ?';
    params.push(req.user.id);
  } else if (driverId) {
    sql += ' AND t.driver_id = ?';
    params.push(parseInt(driverId));
  }
  if (from) { sql += ' AND t.updated_at >= ?'; params.push(from); }
  if (to) { sql += ' AND t.updated_at <= ?'; params.push(to); }
  sql += ' ORDER BY t.updated_at DESC';

  res.json(db.prepare(sql).all(...params));
});

module.exports = router;
