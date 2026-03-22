const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db/init');

// Middleware проверки JWT токена
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  try {
    const token = header.slice(7);
    const payload = jwt.verify(token, config.jwtSecret);
    const user = db.prepare('SELECT id, username, display_name, role FROM users WHERE id = ?').get(payload.userId);
    if (!user) {
      return res.status(401).json({ error: 'Пользователь не найден' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Неверный токен' });
  }
}

// Middleware проверки роли диспетчера
function dispatcherOnly(req, res, next) {
  if (req.user.role !== 'dispatcher') {
    return res.status(403).json({ error: 'Доступ только для диспетчера' });
  }
  next();
}

module.exports = { authMiddleware, dispatcherOnly };
