const express = require('express');
const db = require('../db/init');
const { authMiddleware, dispatcherOnly } = require('../middleware/auth');

const router = express.Router();

// GET /api/reports/dashboard — ключевые метрики для дашборда
router.get('/dashboard', authMiddleware, (req, res) => {
  // Онлайн водители (с открытой сменой)
  const onlineDrivers = db.prepare(
    "SELECT COUNT(DISTINCT driver_id) as count FROM shifts WHERE end_time IS NULL"
  ).get();

  // Активные задания
  const activeTasks = db.prepare(
    "SELECT COUNT(*) as count FROM tasks WHERE status IN ('new', 'accepted', 'in_progress')"
  ).get();

  // Открытые SOS
  const openSos = db.prepare(
    "SELECT COUNT(*) as count FROM sos_alerts WHERE status != 'resolved'"
  ).get();

  // Документы с истекающим сроком (30 дней)
  const expiringDocs = db.prepare(
    "SELECT COUNT(*) as count FROM documents WHERE expires_at IS NOT NULL AND expires_at <= date('now', '+30 days')"
  ).get();

  // Расход топлива за месяц
  const fuelMonth = db.prepare(`
    SELECT COALESCE(SUM(cost), 0) as total_cost, COALESCE(SUM(liters), 0) as total_liters
    FROM fuel_records WHERE created_at >= date('now', 'start of month')
  `).get();

  // Активные смены
  const activeShifts = db.prepare(
    "SELECT COUNT(*) as count FROM shifts WHERE end_time IS NULL"
  ).get();

  res.json({
    online_drivers: onlineDrivers.count,
    active_tasks: activeTasks.count,
    open_sos: openSos.count,
    expiring_docs: expiringDocs.count,
    fuel_cost_month: fuelMonth.total_cost,
    fuel_liters_month: fuelMonth.total_liters,
    active_shifts: activeShifts.count
  });
});

// GET /api/reports/period — отчёт за период
router.get('/period', authMiddleware, (req, res) => {
  const { from, to, driver_id } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'Укажите период (from, to)' });

  const driverFilter = driver_id ? ' AND driver_id = ?' : '';
  const params = driver_id ? [from, to, parseInt(driver_id)] : [from, to];

  // Выполненные задания
  const tasks = db.prepare(`
    SELECT COUNT(*) as completed FROM tasks
    WHERE status = 'done' AND updated_at >= ? AND updated_at <= ?${driverFilter}
  `).get(...params);

  // Часы работы
  const hours = db.prepare(`
    SELECT COALESCE(SUM(
      (julianday(COALESCE(end_time, datetime('now','localtime'))) - julianday(start_time)) * 24
    ), 0) as total
    FROM shifts WHERE start_time >= ? AND start_time <= ?${driverFilter}
  `).get(...params);

  // Топливо
  const fuel = db.prepare(`
    SELECT COALESCE(SUM(liters), 0) as liters, COALESCE(SUM(cost), 0) as cost
    FROM fuel_records WHERE created_at >= ? AND created_at <= ?${driverFilter}
  `).get(...params);

  // Пробег
  const odo = db.prepare(`
    SELECT MIN(odometer) as min_odo, MAX(odometer) as max_odo
    FROM fuel_records WHERE odometer IS NOT NULL AND created_at >= ? AND created_at <= ?${driverFilter}
  `).get(...params);

  // Сообщения
  const messages = db.prepare(`
    SELECT COUNT(*) as count FROM messages
    WHERE created_at >= ? AND created_at <= ?${driver_id ? ' AND sender_id = ?' : ''}
  `).get(...params);

  res.json({
    period: { from, to },
    tasks_completed: tasks.completed,
    total_hours: Math.round(hours.total * 100) / 100,
    fuel_liters: fuel.liters,
    fuel_cost: fuel.cost,
    mileage: (odo.max_odo && odo.min_odo) ? odo.max_odo - odo.min_odo : 0,
    messages_sent: messages.count
  });
});

// GET /api/reports/drivers-rating — сравнение водителей
router.get('/drivers-rating', authMiddleware, (req, res) => {
  const { from, to } = req.query;
  const dateFilter = (from && to);

  const drivers = db.prepare("SELECT id, display_name FROM users WHERE role = 'driver'").all();

  const rating = drivers.map(driver => {
    const dateParams = dateFilter ? [driver.id, from, to] : [driver.id];
    const dateWhere = dateFilter ? ' AND updated_at >= ? AND updated_at <= ?' : '';
    const dateWhereCreated = dateFilter ? ' AND created_at >= ? AND created_at <= ?' : '';
    const dateWhereStart = dateFilter ? ' AND start_time >= ? AND start_time <= ?' : '';

    // Задания
    const tasks = db.prepare(
      `SELECT COUNT(*) as done FROM tasks WHERE driver_id = ? AND status = 'done'${dateWhere}`
    ).get(...dateParams);

    // Часы
    const hours = db.prepare(`
      SELECT COALESCE(SUM(
        (julianday(COALESCE(end_time, datetime('now','localtime'))) - julianday(start_time)) * 24
      ), 0) as total
      FROM shifts WHERE driver_id = ?${dateWhereStart}
    `).get(...dateParams);

    // Топливо и пробег
    const fuel = db.prepare(
      `SELECT COALESCE(SUM(liters), 0) as liters, MIN(odometer) as min_odo, MAX(odometer) as max_odo
       FROM fuel_records WHERE driver_id = ?${dateWhereCreated}`
    ).get(...dateParams);

    const mileage = (fuel.max_odo && fuel.min_odo) ? fuel.max_odo - fuel.min_odo : 0;
    const fuelPer100 = mileage > 0 ? Math.round((fuel.liters / mileage) * 100 * 100) / 100 : 0;

    // Среднее время выполнения задания (в часах)
    const avgTime = db.prepare(`
      SELECT AVG(
        (julianday(updated_at) - julianday(created_at)) * 24
      ) as avg_hours
      FROM tasks WHERE driver_id = ? AND status = 'done'${dateWhere}
    `).get(...dateParams);

    return {
      driver_id: driver.id,
      driver_name: driver.display_name,
      tasks_done: tasks.done,
      total_hours: Math.round(hours.total * 100) / 100,
      fuel_per_100km: fuelPer100,
      avg_task_hours: avgTime.avg_hours ? Math.round(avgTime.avg_hours * 100) / 100 : 0
    };
  });

  res.json(rating);
});

// GET /api/reports/export/csv — экспорт в CSV
router.get('/export/csv', authMiddleware, (req, res) => {
  const { type, from, to, driver_id } = req.query;
  if (!type || !from || !to) return res.status(400).json({ error: 'Укажите type, from, to' });

  let rows = [];
  let header = '';
  const driverFilter = driver_id ? ' AND driver_id = ?' : '';
  const params = driver_id ? [from, to, parseInt(driver_id)] : [from, to];

  switch (type) {
    case 'tasks':
      header = 'ID,Водитель,Название,Статус,Создано,Обновлено';
      rows = db.prepare(`
        SELECT t.id, u.display_name, t.title, t.status, t.created_at, t.updated_at
        FROM tasks t LEFT JOIN users u ON u.id = t.driver_id
        WHERE t.created_at >= ? AND t.created_at <= ?${driverFilter}
        ORDER BY t.created_at DESC
      `).all(...params);
      break;

    case 'shifts':
      header = 'ID,Водитель,Начало,Конец';
      rows = db.prepare(`
        SELECT s.id, u.display_name, s.start_time, s.end_time
        FROM shifts s LEFT JOIN users u ON u.id = s.driver_id
        WHERE s.start_time >= ? AND s.start_time <= ?${driverFilter}
        ORDER BY s.start_time DESC
      `).all(...params);
      break;

    case 'fuel':
      header = 'ID,Водитель,Литры,Стоимость,Одометр,Дата';
      rows = db.prepare(`
        SELECT f.id, u.display_name, f.liters, f.cost, f.odometer, f.created_at
        FROM fuel_records f LEFT JOIN users u ON u.id = f.driver_id
        WHERE f.created_at >= ? AND f.created_at <= ?${driverFilter}
        ORDER BY f.created_at DESC
      `).all(...params);
      break;

    case 'salary':
      header = 'ID,Водитель,Период от,Период до,Оклад,Бонус,Штраф,Итого,Статус';
      rows = db.prepare(`
        SELECT s.id, u.display_name, s.period_from, s.period_to, s.base_salary, s.bonus, s.penalty, s.total, s.status
        FROM salary_records s LEFT JOIN users u ON u.id = s.driver_id
        WHERE s.period_from >= ? AND s.period_to <= ?${driverFilter}
        ORDER BY s.period_from DESC
      `).all(...params);
      break;

    default:
      return res.status(400).json({ error: 'Неверный тип: tasks, shifts, fuel, salary' });
  }

  // Формируем CSV
  const csvRows = rows.map(row => Object.values(row).map(v => `"${v ?? ''}"`).join(','));
  const csv = [header, ...csvRows].join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename=${type}_report.csv`);
  res.send('\uFEFF' + csv); // BOM для корректного отображения в Excel
});

module.exports = router;
