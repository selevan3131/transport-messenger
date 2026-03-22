const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/users — список водителей (только для диспетчера)
router.get('/', authMiddleware, dispatcherOnly, (req, res) => {
  const drivers = db.prepare(
    'SELECT id, username, display_name, role, is_online, created_at FROM users WHERE role = ? ORDER BY display_name'
  ).all('driver');
  res.json(drivers);
});

// GET /api/users/dispatcher — получить данные диспетчера (для водителей)
router.get('/dispatcher', authMiddleware, (req, res) => {
  const dispatcher = db.prepare(
    'SELECT id, display_name, is_online FROM users WHERE role = ?'
  ).get('dispatcher');
  if (!dispatcher) {
    return res.status(404).json({ error: 'Диспетчер не найден' });
  }
  res.json(dispatcher);
});

// POST /api/users — создать водителя (только для диспетчера)
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { username, password, display_name } = req.body;

  if (!username || !password || !display_name) {
    return res.status(400).json({ error: 'Заполните все поля' });
  }

  if (password.length < 4) {
    return res.status(400).json({ error: 'Пароль минимум 4 символа' });
  }

  // Проверяем уникальность логина
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    return res.status(400).json({ error: 'Логин уже занят' });
  }

  const hash = bcrypt.hashSync(password, 10);
  const result = db.prepare(
    'INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)'
  ).run(username, hash, display_name, 'driver');

  res.json({
    id: result.lastInsertRowid,
    username,
    display_name,
    role: 'driver'
  });
});

// DELETE /api/users/:id — удалить водителя (только для диспетчера)
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const id = parseInt(req.params.id);
  const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id);

  if (!user) {
    return res.status(404).json({ error: 'Пользователь не найден' });
  }

  if (user.role !== 'driver') {
    return res.status(400).json({ error: 'Нельзя удалить диспетчера' });
  }

  // Удаляем сообщения водителя
  db.prepare('DELETE FROM messages WHERE sender_id = ? OR receiver_id = ?').run(id, id);
  // Удаляем водителя
  db.prepare('DELETE FROM users WHERE id = ?').run(id);

  res.json({ success: true });
});

module.exports = router;
