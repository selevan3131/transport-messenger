const express = require('express');
const db = require('../db/init');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// GET /api/messages/unread-count/:userId
router.get('/unread-count/:userId', authMiddleware, (req, res) => {
  const userId = parseInt(req.params.userId);
  const result = db.prepare(
    'SELECT COUNT(*) as count FROM messages WHERE sender_id = ? AND receiver_id = ? AND is_read = 0 AND is_deleted = 0'
  ).get(userId, req.user.id);
  res.json({ count: result.count });
});

// GET /api/messages/pinned/:userId — закреплённые сообщения (#6)
router.get('/pinned/:userId', authMiddleware, (req, res) => {
  const userId = parseInt(req.params.userId);
  const myId = req.user.id;
  const pinned = db.prepare(`
    SELECT m.*, pm.created_at as pinned_at FROM pinned_messages pm
    JOIN messages m ON m.id = pm.message_id
    WHERE (m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?)
    ORDER BY pm.created_at DESC
  `).all(myId, userId, userId, myId);
  res.json(pinned);
});

// GET /api/messages/:userId — история переписки
router.get('/:userId', authMiddleware, (req, res) => {
  const userId = parseInt(req.params.userId);
  const myId = req.user.id;
  const limit = parseInt(req.query.limit) || 100;

  const messages = db.prepare(`
    SELECT m.*, rm.text as reply_text, rm.sender_id as reply_sender_id, ru.display_name as reply_sender_name
    FROM messages m
    LEFT JOIN messages rm ON m.reply_to_id = rm.id
    LEFT JOIN users ru ON rm.sender_id = ru.id
    WHERE ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))
      AND m.is_deleted = 0
    ORDER BY m.created_at ASC LIMIT ?
  `).all(myId, userId, userId, myId, limit);

  const getReactions = db.prepare(`
    SELECT mr.emoji, mr.user_id, u.display_name FROM message_reactions mr
    JOIN users u ON u.id = mr.user_id WHERE mr.message_id = ?
  `);

  messages.forEach(m => {
    m.reactions = getReactions.all(m.id);
    if (m.is_edited && m.edited_text) m.text = m.edited_text;
  });

  res.json(messages);
});

// POST /api/messages/read/:userId
router.post('/read/:userId', authMiddleware, (req, res) => {
  const userId = parseInt(req.params.userId);
  db.prepare('UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0').run(userId, req.user.id);
  res.json({ success: true });
});

// PUT /api/messages/:id/edit — редактирование (#5)
router.put('/:id/edit', authMiddleware, (req, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id);
  if (!msg) return res.status(404).json({ error: 'Сообщение не найдено' });
  if (msg.sender_id !== req.user.id) return res.status(403).json({ error: 'Можно редактировать только свои' });
  const created = new Date(msg.created_at);
  if (Date.now() - created.getTime() > 15 * 60 * 1000) return res.status(400).json({ error: 'Время редактирования истекло (15 мин)' });
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Текст не может быть пустым' });
  db.prepare('UPDATE messages SET edited_text = ?, is_edited = 1 WHERE id = ?').run(text, msg.id);
  res.json({ success: true, text, is_edited: 1 });
});

// DELETE /api/messages/:id — удаление (#5)
router.delete('/:id', authMiddleware, (req, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id);
  if (!msg) return res.status(404).json({ error: 'Сообщение не найдено' });
  if (msg.sender_id !== req.user.id && req.user.role !== 'dispatcher') return res.status(403).json({ error: 'Нет доступа' });
  db.prepare('UPDATE messages SET is_deleted = 1 WHERE id = ?').run(msg.id);
  res.json({ success: true });
});

// POST /api/messages/:id/react — реакция (#3)
router.post('/:id/react', authMiddleware, (req, res) => {
  const { emoji } = req.body;
  if (!emoji) return res.status(400).json({ error: 'Укажите эмодзи' });
  const msg = db.prepare('SELECT id FROM messages WHERE id = ?').get(req.params.id);
  if (!msg) return res.status(404).json({ error: 'Сообщение не найдено' });

  const existing = db.prepare('SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(msg.id, req.user.id, emoji);
  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE id = ?').run(existing.id);
    res.json({ action: 'removed', emoji });
  } else {
    db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(msg.id, req.user.id, emoji);
    res.json({ action: 'added', emoji });
  }
});

// POST /api/messages/pin — закрепить/открепить (#6)
router.post('/pin', authMiddleware, (req, res) => {
  const { messageId, chatUserId } = req.body;
  if (!messageId) return res.status(400).json({ error: 'Укажите сообщение' });
  const existing = db.prepare('SELECT id FROM pinned_messages WHERE message_id = ?').get(messageId);
  if (existing) {
    db.prepare('DELETE FROM pinned_messages WHERE id = ?').run(existing.id);
    return res.json({ action: 'unpinned' });
  }
  db.prepare('INSERT INTO pinned_messages (message_id, chat_user_id, pinned_by) VALUES (?, ?, ?)').run(messageId, chatUserId || 0, req.user.id);
  res.json({ action: 'pinned' });
});

module.exports = router;
