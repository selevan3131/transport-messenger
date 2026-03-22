const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const db = require('./db/init');

const app = express();
const server = createServer(app);
const io = new Server(server, {
  pingInterval: 10000,    // пинг каждые 10 сек
  pingTimeout: 30000,     // таймаут 30 сек (для мобильного интернета)
  transports: ['websocket', 'polling'],
  allowUpgrades: true,
});

// Middleware
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: false }));

// Статические файлы
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(config.uploadsDir));

// API маршруты
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/messages', require('./routes/messages'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/shifts', require('./routes/shifts'));
app.use('/api/fuel', require('./routes/fuel'));
app.use('/api/documents', require('./routes/documents'));
app.use('/api/broadcast', require('./routes/broadcast'));
app.use('/api/gps', require('./routes/gps'));
app.use('/api/vehicles', require('./routes/vehicles'));
app.use('/api/maintenance', require('./routes/maintenance'));
app.use('/api/breakdowns', require('./routes/breakdowns'));
app.use('/api/inspections', require('./routes/inspections'));
app.use('/api/salary', require('./routes/salary'));
app.use('/api/webhooks', require('./routes/webhooks'));
app.use('/api/sos', require('./routes/sos'));
app.use('/api/templates', require('./routes/templates'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/backup', require('./routes/backup'));
app.use('/api/signatures', require('./routes/signatures'));
app.use('/api/mileage', require('./routes/mileage'));
app.use('/api/push', require('./routes/push'));

// Поиск по сообщениям
app.get('/api/search', require('./middleware/auth').authMiddleware, (req, res) => {
  const q = req.query.q;
  if (!q || q.length < 2) return res.json([]);
  const messages = db.prepare(`
    SELECT m.*, u.display_name as sender_name FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE (m.sender_id = ? OR m.receiver_id = ?) AND m.text LIKE ? AND m.is_deleted = 0
    ORDER BY m.created_at DESC LIMIT 50
  `).all(req.user.id, req.user.id, '%' + q + '%');
  res.json(messages);
});

// Socket.io
require('./socket/chat')(io);

// Автобэкап БД каждые 6 часов (#52)
const backupsDir = path.join(__dirname, '..', 'backups');
if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

setInterval(() => {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupsDir, `messenger-${timestamp}.db`);
    fs.copyFileSync(path.join(__dirname, 'db', 'messenger.db'), backupPath);
    const stats = fs.statSync(backupPath);
    db.prepare('INSERT INTO backup_log (file_path, size_bytes) VALUES (?, ?)').run(backupPath, stats.size);
    console.log('Автобэкап создан:', backupPath);

    // Удаляем бэкапы старше 7 дней
    const old = db.prepare("SELECT id, file_path FROM backup_log WHERE created_at < datetime('now', '-7 days', 'localtime')").all();
    old.forEach(b => {
      try { fs.unlinkSync(b.file_path); } catch(e) {}
      db.prepare('DELETE FROM backup_log WHERE id = ?').run(b.id);
    });
  } catch(e) { console.error('Ошибка автобэкапа:', e.message); }
}, 6 * 60 * 60 * 1000);

// Напоминания о документах каждые 12 часов (#34)
setInterval(() => {
  try {
    const docs = db.prepare(`
      SELECT d.*, u.display_name as driver_name FROM documents d
      JOIN users u ON u.id = d.driver_id
      WHERE d.expires_at IS NOT NULL AND d.expires_at <= date('now', '+30 days', 'localtime') AND d.is_archived = 0
    `).all();
    if (docs.length > 0) {
      console.log(`Напоминание: ${docs.length} документ(ов) истекают в ближайшие 30 дней`);
    }
  } catch(e) {}
}, 12 * 60 * 60 * 1000);

// Запуск
server.listen(config.port, () => {
  console.log(`Сервер запущен: http://localhost:${config.port}`);
});
