const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/salary — список записей зарплат
router.get('/', authMiddleware, (req, res) => {
  const driverId = req.query.driver_id;
  let sql = `SELECT s.*, u.display_name as driver_name
    FROM salary_records s
    LEFT JOIN users u ON u.id = s.driver_id WHERE 1=1`;
  const params = [];

  if (driverId) {
    sql += ' AND s.driver_id = ?';
    params.push(parseInt(driverId));
  }
  sql += ' ORDER BY s.created_at DESC';

  res.json(db.prepare(sql).all(...params));
});

// GET /api/salary/calculate/:driverId — расчёт зарплаты за период
router.get('/calculate/:driverId', authMiddleware, (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Укажите период (from, to)' });
  const driverId = parseInt(req.params.driverId);

  // Количество смен и часов
  const shifts = db.prepare(`
    SELECT COUNT(*) as count,
      COALESCE(SUM(
        (julianday(COALESCE(end_time, datetime('now','localtime'))) - julianday(start_time)) * 24
      ), 0) as total_hours
    FROM shifts WHERE driver_id = ? AND start_time >= ? AND start_time <= ?
  `).get(driverId, from, to);

  // Выполненные задания
  const tasks = db.prepare(`
    SELECT COUNT(*) as done FROM tasks
    WHERE driver_id = ? AND status = 'done' AND updated_at >= ? AND updated_at <= ?
  `).get(driverId, from, to);

  // Расходы на топливо
  const fuel = db.prepare(`
    SELECT COALESCE(SUM(cost), 0) as total_cost, COALESCE(SUM(liters), 0) as total_liters
    FROM fuel_records WHERE driver_id = ? AND created_at >= ? AND created_at <= ?
  `).get(driverId, from, to);

  // Пробег по одометру (разница макс и мин)
  const odometer = db.prepare(`
    SELECT MIN(odometer) as min_odo, MAX(odometer) as max_odo
    FROM fuel_records WHERE driver_id = ? AND odometer IS NOT NULL AND created_at >= ? AND created_at <= ?
  `).get(driverId, from, to);

  const mileage = (odometer.max_odo && odometer.min_odo) ? odometer.max_odo - odometer.min_odo : 0;

  res.json({
    driver_id: driverId,
    period: { from, to },
    shifts_count: shifts.count,
    total_hours: Math.round(shifts.total_hours * 100) / 100,
    tasks_done: tasks.done,
    fuel_cost: fuel.total_cost,
    fuel_liters: fuel.total_liters,
    mileage
  });
});

// POST /api/salary — создать запись зарплаты (диспетчер)
router.post('/', authMiddleware, dispatcherOnly, (req, res) => {
  const { driver_id, period_from, period_to, base_salary, bonus, penalty, total, note } = req.body;
  if (!driver_id || !period_from || !period_to) {
    return res.status(400).json({ error: 'Укажите водителя и период' });
  }

  const result = db.prepare(`
    INSERT INTO salary_records (driver_id, period_from, period_to, base_salary, bonus, penalty, total, note, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')
  `).run(driver_id, period_from, period_to, base_salary || 0, bonus || 0, penalty || 0, total || 0, note || null);

  res.json({ id: result.lastInsertRowid, status: 'draft' });
});

// PUT /api/salary/:id — обновить запись зарплаты
router.put('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const record = db.prepare('SELECT * FROM salary_records WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Запись не найдена' });

  const { base_salary, bonus, penalty, total, note } = req.body;
  db.prepare(`
    UPDATE salary_records SET base_salary = ?, bonus = ?, penalty = ?, total = ?, note = ?
    WHERE id = ?
  `).run(
    base_salary ?? record.base_salary,
    bonus ?? record.bonus,
    penalty ?? record.penalty,
    total ?? record.total,
    note ?? record.note,
    req.params.id
  );
  res.json({ success: true });
});

// PUT /api/salary/:id/status — сменить статус: draft -> approved -> paid
router.put('/:id/status', authMiddleware, dispatcherOnly, (req, res) => {
  const { status } = req.body;
  const record = db.prepare('SELECT * FROM salary_records WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Запись не найдена' });

  // Проверяем допустимые переходы статуса
  const transitions = { draft: 'approved', approved: 'paid' };
  if (transitions[record.status] !== status) {
    return res.status(400).json({ error: `Нельзя сменить статус с "${record.status}" на "${status}"` });
  }

  db.prepare("UPDATE salary_records SET status = ? WHERE id = ?")
    .run(status, req.params.id);
  res.json({ success: true, status });
});

// DELETE /api/salary/:id — удалить запись (только черновик)
router.delete('/:id', authMiddleware, dispatcherOnly, (req, res) => {
  const record = db.prepare('SELECT * FROM salary_records WHERE id = ?').get(req.params.id);
  if (!record) return res.status(404).json({ error: 'Запись не найдена' });
  if (record.status !== 'draft') return res.status(400).json({ error: 'Можно удалить только черновик' });

  db.prepare('DELETE FROM salary_records WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

module.exports = router;
