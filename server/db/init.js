const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const path = require('path');

const dbPath = path.join(__dirname, 'messenger.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Создание всех таблиц
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('dispatcher', 'driver')),
    is_online INTEGER DEFAULT 0,
    vehicle_id INTEGER,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    text TEXT,
    file_path TEXT,
    file_name TEXT,
    is_read INTEGER DEFAULT 0,
    reply_to_id INTEGER,
    is_edited INTEGER DEFAULT 0,
    is_deleted INTEGER DEFAULT 0,
    is_priority INTEGER DEFAULT 0,
    edited_text TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (sender_id) REFERENCES users(id),
    FOREIGN KEY (receiver_id) REFERENCES users(id),
    FOREIGN KEY (reply_to_id) REFERENCES messages(id)
  );

  CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(sender_id, receiver_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(receiver_id, is_read) WHERE is_read = 0;

  CREATE TABLE IF NOT EXISTS message_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (message_id) REFERENCES messages(id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    UNIQUE(message_id, user_id, emoji)
  );

  CREATE TABLE IF NOT EXISTS pinned_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL UNIQUE,
    chat_user_id INTEGER NOT NULL,
    pinned_by INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (message_id) REFERENCES messages(id),
    FOREIGN KEY (pinned_by) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS message_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    category TEXT DEFAULT 'general',
    role TEXT DEFAULT 'dispatcher',
    sort_order INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS broadcasts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (sender_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    route_from TEXT,
    route_to TEXT,
    cargo TEXT,
    status TEXT DEFAULT 'new' CHECK(status IN ('new','accepted','in_progress','done','cancelled')),
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS task_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    driver_id INTEGER NOT NULL,
    file_path TEXT NOT NULL,
    file_name TEXT,
    photo_type TEXT DEFAULT 'other' CHECK(photo_type IN ('loading','unloading','document','damage','other')),
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (task_id) REFERENCES tasks(id),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS shifts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    start_time TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    end_time TEXT,
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS fuel_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    liters REAL NOT NULL,
    cost REAL,
    odometer INTEGER,
    card_number TEXT,
    note TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    doc_type TEXT NOT NULL CHECK(doc_type IN ('license','sts','insurance','medical','contract','waybill','act','other')),
    doc_name TEXT NOT NULL,
    file_path TEXT,
    expires_at TEXT,
    is_archived INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS gps_locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    speed REAL,
    heading REAL,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plate_number TEXT NOT NULL,
    brand TEXT,
    model TEXT,
    year INTEGER,
    vin TEXT,
    assigned_driver_id INTEGER,
    odometer INTEGER DEFAULT 0,
    fuel_type TEXT DEFAULT 'diesel',
    tank_volume REAL,
    insurance_expires TEXT,
    inspection_expires TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (assigned_driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS maintenance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('oil','tires','brakes','filter','battery','coolant','transmission','inspection','other')),
    description TEXT,
    odometer INTEGER,
    cost REAL,
    performed_at TEXT DEFAULT (datetime('now', 'localtime')),
    next_date TEXT,
    next_odometer INTEGER,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id)
  );

  CREATE TABLE IF NOT EXISTS breakdowns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER,
    driver_id INTEGER NOT NULL,
    description TEXT NOT NULL,
    severity TEXT DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
    status TEXT DEFAULT 'reported' CHECK(status IN ('reported','in_repair','fixed')),
    photos TEXT,
    lat REAL,
    lng REAL,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    resolved_at TEXT,
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS inspections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER,
    driver_id INTEGER NOT NULL,
    checklist TEXT NOT NULL,
    photos TEXT,
    odometer INTEGER,
    result TEXT DEFAULT 'pass' CHECK(result IN ('pass','fail')),
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS salary_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    period_from TEXT NOT NULL,
    period_to TEXT NOT NULL,
    base_salary REAL DEFAULT 0,
    per_km REAL DEFAULT 0,
    total_km REAL DEFAULT 0,
    bonus REAL DEFAULT 0,
    penalty REAL DEFAULT 0,
    fuel_cost REAL DEFAULT 0,
    total REAL DEFAULT 0,
    note TEXT,
    status TEXT DEFAULT 'draft' CHECK(status IN ('draft','approved','paid')),
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS webhooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    url TEXT NOT NULL,
    events TEXT NOT NULL,
    secret TEXT,
    is_active INTEGER DEFAULT 1,
    last_triggered TEXT,
    last_status INTEGER,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS sos_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL,
    lat REAL,
    lng REAL,
    message TEXT,
    status TEXT DEFAULT 'active' CHECK(status IN ('active','acknowledged','resolved')),
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    resolved_at TEXT,
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS document_signatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_type TEXT NOT NULL,
    reference_id INTEGER,
    signer_id INTEGER NOT NULL,
    signer_name TEXT NOT NULL,
    signature_data TEXT NOT NULL,
    signed_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (signer_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS backup_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_path TEXT NOT NULL,
    size_bytes INTEGER,
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS mileage_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER,
    driver_id INTEGER NOT NULL,
    odometer_start INTEGER,
    odometer_end INTEGER,
    distance REAL,
    source TEXT DEFAULT 'manual' CHECK(source IN ('manual','gps')),
    date TEXT DEFAULT (date('now', 'localtime')),
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
    FOREIGN KEY (driver_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL,
    keys_p256dh TEXT NOT NULL,
    keys_auth TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_driver ON tasks(driver_id, status);
  CREATE INDEX IF NOT EXISTS idx_shifts_driver ON shifts(driver_id, start_time);
  CREATE INDEX IF NOT EXISTS idx_fuel_driver ON fuel_records(driver_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_gps_driver ON gps_locations(driver_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_docs_driver ON documents(driver_id, expires_at);
  CREATE INDEX IF NOT EXISTS idx_reactions_msg ON message_reactions(message_id);
  CREATE INDEX IF NOT EXISTS idx_vehicles_driver ON vehicles(assigned_driver_id);
  CREATE INDEX IF NOT EXISTS idx_maintenance_vehicle ON maintenance(vehicle_id, next_date);
  CREATE INDEX IF NOT EXISTS idx_breakdowns_vehicle ON breakdowns(vehicle_id, status);
  CREATE INDEX IF NOT EXISTS idx_inspections_driver ON inspections(driver_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_sos_status ON sos_alerts(status, created_at);
  CREATE INDEX IF NOT EXISTS idx_mileage_driver ON mileage_records(driver_id, date);
`);

// Миграции для существующих БД
const migrations = [
  'ALTER TABLE messages ADD COLUMN reply_to_id INTEGER',
  'ALTER TABLE messages ADD COLUMN is_edited INTEGER DEFAULT 0',
  'ALTER TABLE messages ADD COLUMN is_deleted INTEGER DEFAULT 0',
  'ALTER TABLE messages ADD COLUMN is_priority INTEGER DEFAULT 0',
  'ALTER TABLE messages ADD COLUMN edited_text TEXT',
  'ALTER TABLE fuel_records ADD COLUMN card_number TEXT',
  'ALTER TABLE documents ADD COLUMN is_archived INTEGER DEFAULT 0',
  'ALTER TABLE users ADD COLUMN vehicle_id INTEGER',
  'ALTER TABLE gps_locations ADD COLUMN heading REAL',
];
migrations.forEach(sql => { try { db.exec(sql); } catch(e) {} });

// Учётка диспетчера
const existingAdmin = db.prepare('SELECT id FROM users WHERE role = ?').get('dispatcher');
if (!existingAdmin) {
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)').run('admin', hash, 'Диспетчер', 'dispatcher');
  console.log('Создана учётная запись диспетчера: admin / admin123');
}

// Начальные шаблоны
const templatesExist = db.prepare('SELECT COUNT(*) as c FROM message_templates').get();
if (templatesExist.c === 0) {
  const tpls = [
    ['Подтвердите получение груза', 'delivery', 'dispatcher'],
    ['Отправьте фото накладной', 'documents', 'dispatcher'],
    ['Сообщите время прибытия', 'logistics', 'dispatcher'],
    ['Ожидайте на месте', 'general', 'dispatcher'],
    ['Срочно свяжитесь', 'urgent', 'dispatcher'],
    ['Выезжайте на загрузку', 'logistics', 'dispatcher'],
    ['Принял', 'status', 'driver'],
    ['В пути', 'status', 'driver'],
    ['На месте', 'status', 'driver'],
    ['Задержка', 'status', 'driver'],
    ['Готово', 'status', 'driver'],
    ['Загрузка завершена', 'delivery', 'driver'],
    ['Выгрузка завершена', 'delivery', 'driver'],
    ['Нужна помощь', 'urgent', 'driver'],
  ];
  const ins = db.prepare('INSERT INTO message_templates (text, category, role, sort_order) VALUES (?, ?, ?, ?)');
  tpls.forEach((t, i) => ins.run(t[0], t[1], t[2], i));
}

module.exports = db;
