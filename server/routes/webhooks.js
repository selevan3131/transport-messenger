const express = require('express');
const crypto = require('crypto');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/webhooks — список вебхуков (диспетчер)
router.get('/', authMiddleware, dispatcherOnly, (req, res) => {
  const webhooks = db.prepare('SELECT * FROM webhooks ORDER BY created_at DESC').all();
  res.json(webhooks);
});

// POST /api/webhooks — создать вебхук
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { url, events, secret } = req.body;
  if (!url || !events) return res.status(400).json({ error: 'Укажите URL и события' });

  const result = db.prepare(
    'INSERT INTO webhooks (url, events, secret, is_active) VALUES (?, ?, ?, 1)'
  ).run(url, events, secret || null);

  res.json({ id: result.lastInsertRowid });
});

// PUT /api/webhooks/:id — обновить вебхук
router.put('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const webhook = db.prepare('SELECT id FROM webhooks WHERE id = ?').get(req.params.id);
  if (!webhook) return res.status(404).json({ error: 'Вебхук не найден' });

  const { url, events, secret, is_active } = req.body;
  db.prepare(`
    UPDATE webhooks SET url = COALESCE(?, url), events = COALESCE(?, events),
    secret = COALESCE(?, secret), is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(url || null, events || null, secret || null, is_active ?? null, req.params.id);

  res.json({ success: true });
});

// DELETE /api/webhooks/:id — удалить вебхук
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const webhook = db.prepare('SELECT id FROM webhooks WHERE id = ?').get(req.params.id);
  if (!webhook) return res.status(404).json({ error: 'Вебхук не найден' });

  db.prepare('DELETE FROM webhooks WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// POST /api/webhooks/test/:id — отправить тестовый payload
router.post('/test/:id', authMiddleware, dispatcherOnly, async (req, res) => {
  const webhook = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id);
  if (!webhook) return res.status(404).json({ error: 'Вебхук не найден' });

  const payload = JSON.stringify({
    event: 'test',
    data: { message: 'Тестовое событие' },
    timestamp: new Date().toISOString()
  });

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (webhook.secret) {
      headers['X-Webhook-Signature'] = crypto.createHmac('sha256', webhook.secret).update(payload).digest('hex');
    }

    const response = await fetch(webhook.url, { method: 'POST', headers, body: payload });
    res.json({ success: true, status: response.status });
  } catch (err) {
    res.status(502).json({ error: 'Ошибка отправки', details: err.message });
  }
});

// Функция отправки событий на все подходящие вебхуки
async function triggerWebhooks(event, data) {
  const webhooks = db.prepare('SELECT * FROM webhooks WHERE is_active = 1').all();

  for (const webhook of webhooks) {
    // Проверяем, подписан ли вебхук на это событие
    const subscribedEvents = webhook.events.split(',').map(e => e.trim());
    if (!subscribedEvents.includes(event) && !subscribedEvents.includes('*')) continue;

    const payload = JSON.stringify({ event, data, timestamp: new Date().toISOString() });
    const headers = { 'Content-Type': 'application/json' };

    if (webhook.secret) {
      headers['X-Webhook-Signature'] = crypto.createHmac('sha256', webhook.secret).update(payload).digest('hex');
    }

    try {
      await fetch(webhook.url, { method: 'POST', headers, body: payload });
    } catch (err) {
      // Логируем ошибку, но не прерываем
      console.error(`Ошибка вебхука ${webhook.id} (${webhook.url}):`, err.message);
    }
  }
}

module.exports = router;
module.exports.triggerWebhooks = triggerWebhooks;
