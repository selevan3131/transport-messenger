const express = require('express');
const webpush = require('web-push');
const db = require('../db/init');
const config = require('../config');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();

// Настройка web-push
webpush.setVapidDetails(
  'mailto:se590@yandex.ru',
  config.vapidPublicKey,
  config.vapidPrivateKey
);

// GET /api/push/vapid-key — публичный VAPID ключ для клиента
router.get('/vapid-key', (req, res) => {
  res.json({ publicKey: config.vapidPublicKey });
});

// POST /api/push/subscribe — подписка на push-уведомления
router.post('/subscribe', authMiddleware, (req, res) => {
  const { endpoint, keys } = req.body;
  if (!endpoint || !keys || !keys.p256dh || !keys.auth) {
    return res.status(400).json({ error: 'Неверные данные подписки' });
  }

  // Удаляем старые подписки этого пользователя с тем же endpoint
  db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(req.user.id, endpoint);

  // Сохраняем новую подписку
  db.prepare('INSERT INTO push_subscriptions (user_id, endpoint, keys_p256dh, keys_auth) VALUES (?, ?, ?, ?)')
    .run(req.user.id, endpoint, keys.p256dh, keys.auth);

  res.json({ success: true });
});

// POST /api/push/unsubscribe — отписка
router.post('/unsubscribe', authMiddleware, (req, res) => {
  const { endpoint } = req.body;
  db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(req.user.id, endpoint);
  res.json({ success: true });
});

// Функция отправки push-уведомления пользователю
function sendPushToUser(userId, payload) {
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId);

  subs.forEach(sub => {
    const subscription = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys_p256dh, auth: sub.keys_auth }
    };

    webpush.sendNotification(subscription, JSON.stringify(payload)).catch(err => {
      // Если подписка протухла — удаляем
      if (err.statusCode === 410 || err.statusCode === 404) {
        db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
      }
    });
  });
}

module.exports = router;
module.exports.sendPushToUser = sendPushToUser;
