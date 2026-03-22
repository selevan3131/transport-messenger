const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db/init');

const connectedUsers = new Map();

// Вебхук-триггер (если модуль загружен)
let triggerWebhooks = () => {};
try { triggerWebhooks = require('../routes/webhooks').triggerWebhooks; } catch(e) {}

// Push-уведомления
let sendPushToUser = () => {};
try { sendPushToUser = require('../routes/push').sendPushToUser; } catch(e) {}

module.exports = function(io) {
  // Проверка токена
  io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('Требуется авторизация'));
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      const user = db.prepare('SELECT id, username, display_name, role FROM users WHERE id = ?').get(payload.userId);
      if (!user) return next(new Error('Пользователь не найден'));
      socket.user = user;
      next();
    } catch (err) { next(new Error('Неверный токен')); }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    console.log(`Подключён: ${user.display_name} (${user.role})`);

    connectedUsers.set(user.id, socket.id);
    db.prepare('UPDATE users SET is_online = 1 WHERE id = ?').run(user.id);
    io.emit('user:online', { userId: user.id });
    socket.emit('users:online-list', Array.from(connectedUsers.keys()));

    // ===== Отправка сообщения (с reply_to и priority) =====
    socket.on('message:send', (data) => {
      const { receiverId, text, filePath, fileName, forwardedFrom, replyToId, isPriority } = data;
      if (!receiverId || (!text && !filePath)) return;

      const result = db.prepare(
        'INSERT INTO messages (sender_id, receiver_id, text, file_path, file_name, reply_to_id, is_priority) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(user.id, receiverId, text || null, filePath || null, fileName || null, replyToId || null, isPriority ? 1 : 0);

      // Получаем reply данные если есть
      let replyData = null;
      if (replyToId) {
        const rm = db.prepare('SELECT m.text, m.sender_id, u.display_name as sender_name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?').get(replyToId);
        if (rm) replyData = rm;
      }

      const message = {
        id: result.lastInsertRowid,
        sender_id: user.id, receiver_id: receiverId,
        text: text || null, file_path: filePath || null, file_name: fileName || null,
        is_read: 0, is_delivered: 0, is_priority: isPriority ? 1 : 0,
        reply_to_id: replyToId || null, reply_text: replyData?.text, reply_sender_name: replyData?.sender_name,
        created_at: new Date().toLocaleString('ru-RU'),
        sender_name: user.display_name, forwarded_from: forwardedFrom || null
      };

      socket.emit('message:sent', message);

      const receiverSocketId = connectedUsers.get(receiverId);
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('message:new', message);
        socket.emit('message:delivered', { messageId: message.id, deliveredTo: receiverId });
      } else {
        // Получатель офлайн — отправляем push-уведомление
        sendPushToUser(receiverId, {
          title: isPriority ? '🚨 ' + user.display_name : user.display_name,
          body: text || '📎 Файл',
          data: { senderId: user.id, messageId: message.id, url: '/' }
        });
      }

      triggerWebhooks('message', { from: user.display_name, to: receiverId, text: text || '[файл]' });
    });

    // ===== Прочитано =====
    socket.on('message:read', (data) => {
      const { senderId } = data;
      if (!senderId) return;
      db.prepare('UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ? AND is_read = 0').run(senderId, user.id);
      const senderSocketId = connectedUsers.get(senderId);
      if (senderSocketId) io.to(senderSocketId).emit('message:read-ack', { readBy: user.id });
    });

    // ===== Реакция (#3) =====
    socket.on('message:react', (data) => {
      const { messageId, emoji } = data;
      if (!messageId || !emoji) return;

      const existing = db.prepare('SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(messageId, user.id, emoji);
      if (existing) {
        db.prepare('DELETE FROM message_reactions WHERE id = ?').run(existing.id);
      } else {
        try { db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(messageId, user.id, emoji); } catch(e) {}
      }

      // Оповещаем обе стороны
      const msg = db.prepare('SELECT sender_id, receiver_id FROM messages WHERE id = ?').get(messageId);
      if (msg) {
        const reactions = db.prepare('SELECT mr.emoji, mr.user_id, u.display_name FROM message_reactions mr JOIN users u ON u.id = mr.user_id WHERE mr.message_id = ?').all(messageId);
        const targets = [msg.sender_id, msg.receiver_id];
        targets.forEach(uid => {
          const sid = connectedUsers.get(uid);
          if (sid) io.to(sid).emit('message:reaction-update', { messageId, reactions });
        });
      }
    });

    // ===== Редактирование (#5) =====
    socket.on('message:edit', (data) => {
      const { messageId, text } = data;
      if (!messageId || !text) return;
      const msg = db.prepare('SELECT * FROM messages WHERE id = ? AND sender_id = ?').get(messageId, user.id);
      if (!msg) return;
      db.prepare('UPDATE messages SET edited_text = ?, is_edited = 1 WHERE id = ?').run(text, messageId);
      const targets = [msg.sender_id, msg.receiver_id];
      targets.forEach(uid => {
        const sid = connectedUsers.get(uid);
        if (sid) io.to(sid).emit('message:edited', { messageId, text, is_edited: 1 });
      });
    });

    // ===== Удаление (#5) =====
    socket.on('message:delete', (data) => {
      const { messageId } = data;
      if (!messageId) return;
      const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
      if (!msg) return;
      if (msg.sender_id !== user.id && user.role !== 'dispatcher') return;
      db.prepare('UPDATE messages SET is_deleted = 1 WHERE id = ?').run(messageId);
      const targets = [msg.sender_id, msg.receiver_id];
      targets.forEach(uid => {
        const sid = connectedUsers.get(uid);
        if (sid) io.to(sid).emit('message:deleted', { messageId });
      });
    });

    // ===== Закрепление (#6) =====
    socket.on('message:pin', (data) => {
      const { messageId, chatUserId } = data;
      if (!messageId) return;
      const existing = db.prepare('SELECT id FROM pinned_messages WHERE message_id = ?').get(messageId);
      let action;
      if (existing) {
        db.prepare('DELETE FROM pinned_messages WHERE id = ?').run(existing.id);
        action = 'unpinned';
      } else {
        db.prepare('INSERT INTO pinned_messages (message_id, chat_user_id, pinned_by) VALUES (?, ?, ?)').run(messageId, chatUserId || 0, user.id);
        action = 'pinned';
      }
      const msg = db.prepare('SELECT sender_id, receiver_id FROM messages WHERE id = ?').get(messageId);
      if (msg) {
        [msg.sender_id, msg.receiver_id].forEach(uid => {
          const sid = connectedUsers.get(uid);
          if (sid) io.to(sid).emit('message:pinned', { messageId, action });
        });
      }
    });

    // ===== Набор текста =====
    socket.on('typing:start', (data) => {
      const sid = connectedUsers.get(data.receiverId);
      if (sid) io.to(sid).emit('typing:start', { userId: user.id, name: user.display_name });
    });
    socket.on('typing:stop', (data) => {
      const sid = connectedUsers.get(data.receiverId);
      if (sid) io.to(sid).emit('typing:stop', { userId: user.id });
    });

    // ===== Рассылка =====
    socket.on('broadcast:send', (data) => {
      if (user.role !== 'dispatcher') return;
      const { text } = data;
      if (!text) return;
      const result = db.prepare('INSERT INTO broadcasts (sender_id, text) VALUES (?, ?)').run(user.id, text);
      const broadcast = { id: result.lastInsertRowid, text, sender_name: user.display_name, created_at: new Date().toLocaleString('ru-RU') };
      socket.broadcast.emit('broadcast:new', broadcast);
      socket.emit('broadcast:sent', broadcast);

      // Push всем офлайн-водителям
      const drivers = db.prepare("SELECT id FROM users WHERE role = 'driver'").all();
      drivers.forEach(d => {
        if (!connectedUsers.has(d.id)) {
          sendPushToUser(d.id, { title: 'Рассылка', body: text, data: { url: '/' } });
        }
      });

      triggerWebhooks('broadcast', { text, from: user.display_name });
    });

    // ===== Пересылка =====
    socket.on('message:forward', (data) => {
      if (user.role !== 'dispatcher') return;
      const { messageId, toDriverId } = data;
      if (!messageId || !toDriverId) return;
      const original = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
      if (!original) return;
      const sender = db.prepare('SELECT display_name FROM users WHERE id = ?').get(original.sender_id);
      const forwardLabel = 'Переслано от ' + (sender ? sender.display_name : 'неизвестного');
      const result = db.prepare('INSERT INTO messages (sender_id, receiver_id, text, file_path, file_name) VALUES (?, ?, ?, ?, ?)').run(user.id, toDriverId, original.text || null, original.file_path || null, original.file_name || null);
      const message = {
        id: result.lastInsertRowid, sender_id: user.id, receiver_id: toDriverId,
        text: original.text || null, file_path: original.file_path || null, file_name: original.file_name || null,
        is_read: 0, created_at: new Date().toLocaleString('ru-RU'),
        sender_name: user.display_name, forwarded_from: forwardLabel
      };
      socket.emit('message:forwarded', { messageId, toDriverId, newMessage: message });
      const receiverSocketId = connectedUsers.get(toDriverId);
      if (receiverSocketId) {
        io.to(receiverSocketId).emit('message:new', message);
      } else {
        sendPushToUser(toDriverId, { title: user.display_name, body: original.text || '📎 Файл', data: { url: '/' } });
      }
    });

    // ===== SOS (#55) =====
    socket.on('sos:alert', (data) => {
      const { lat, lng, message } = data;
      const result = db.prepare('INSERT INTO sos_alerts (driver_id, lat, lng, message) VALUES (?, ?, ?, ?)').run(user.id, lat || null, lng || null, message || 'SOS!');
      const alert = {
        id: result.lastInsertRowid, driver_id: user.id, driver_name: user.display_name,
        lat, lng, message: message || 'SOS!', status: 'active', created_at: new Date().toLocaleString('ru-RU')
      };
      // Оповещаем всех диспетчеров (онлайн + push офлайн)
      const dispatchers = db.prepare("SELECT id FROM users WHERE role = 'dispatcher'").all();
      dispatchers.forEach(d => {
        const sid = connectedUsers.get(d.id);
        if (sid) {
          io.to(sid).emit('sos:new', alert);
        } else {
          sendPushToUser(d.id, { title: '🆘 SOS — ' + user.display_name, body: message || 'Экстренный сигнал!', data: { url: '/' } });
        }
      });
      triggerWebhooks('sos', { driver: user.display_name, lat, lng, message: message || 'SOS!' });
    });

    socket.on('sos:acknowledge', (data) => {
      if (user.role !== 'dispatcher') return;
      db.prepare("UPDATE sos_alerts SET status = 'acknowledged' WHERE id = ?").run(data.alertId);
      io.emit('sos:updated', { alertId: data.alertId, status: 'acknowledged' });
    });

    socket.on('sos:resolve', (data) => {
      if (user.role !== 'dispatcher') return;
      db.prepare("UPDATE sos_alerts SET status = 'resolved', resolved_at = datetime('now','localtime') WHERE id = ?").run(data.alertId);
      io.emit('sos:updated', { alertId: data.alertId, status: 'resolved' });
    });

    // ===== GPS =====
    socket.on('gps:update', (data) => {
      if (user.role !== 'driver') return;
      const { lat, lng, speed, heading } = data;
      if (lat == null || lng == null) return;
      db.prepare('INSERT INTO gps_locations (driver_id, lat, lng, speed, heading) VALUES (?, ?, ?, ?, ?)').run(user.id, lat, lng, speed || null, heading || null);
      connectedUsers.forEach((socketId, userId) => {
        const u = db.prepare('SELECT role FROM users WHERE id = ?').get(userId);
        if (u && u.role === 'dispatcher') io.to(socketId).emit('gps:update', { driverId: user.id, name: user.display_name, lat, lng, speed, heading });
      });
    });

    // ===== Задания =====
    socket.on('task:status', (data) => {
      const { taskId, status } = data;
      if (!taskId || !status) return;
      db.prepare("UPDATE tasks SET status = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(status, taskId);
      io.emit('task:updated', { taskId, status, driverName: user.display_name, driverId: user.id });
      triggerWebhooks('task', { taskId, status, driver: user.display_name });
    });

    // ===== Отключение =====
    socket.on('disconnect', () => {
      console.log(`Отключён: ${user.display_name}`);
      connectedUsers.delete(user.id);
      db.prepare('UPDATE users SET is_online = 0 WHERE id = ?').run(user.id);
      io.emit('user:offline', { userId: user.id });
    });

    // Пинг
    socket.on('ping', () => {});
  });
};
