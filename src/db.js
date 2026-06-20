const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const { getAllIncludedCounts } = require("./config/photoTypes");

const dataDir = path.join(__dirname, "..", "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "famphoto.db");
const db = new Database(dbPath);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS photo_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      base_cost REAL NOT NULL DEFAULT 0,
      extra_print_price REAL NOT NULL DEFAULT 0,
      included_count INTEGER NOT NULL DEFAULT 0,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      photo_type_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ordered',
      base_amount REAL NOT NULL DEFAULT 0,
      extra_print_count INTEGER NOT NULL DEFAULT 0,
      extra_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      delivery_method TEXT NOT NULL DEFAULT 'pickup',
      delivery_address TEXT,
      shooting_date TEXT,
      delivery_date TEXT,
      remark TEXT,
      pickup_code TEXT,
      picked_up_at TEXT,
      tracking_no TEXT,
      shipping_company TEXT,
      logistics_status TEXT DEFAULT 'pending',
      shipped_at TEXT,
      received_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (photo_type_code) REFERENCES photo_types(code)
    );

    CREATE TABLE IF NOT EXISTS order_details (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE,
      spec TEXT,
      bg_color TEXT,
      print_copies INTEGER,
      people_count INTEGER,
      outfit_count INTEGER,
      need_album INTEGER DEFAULT 0,
      need_frame INTEGER DEFAULT 0,
      album_price REAL DEFAULT 0,
      frame_price REAL DEFAULT 0,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sample_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      photo_url TEXT NOT NULL,
      is_selected INTEGER NOT NULL DEFAULT 0,
      print_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS order_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_orders_photo_type ON orders(photo_type_code);
    CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
  `);

  const cols = db
    .prepare("PRAGMA table_info(photo_types)")
    .all()
    .map((c) => c.name);
  if (!cols.includes("included_count")) {
    db.exec(
      "ALTER TABLE photo_types ADD COLUMN included_count INTEGER NOT NULL DEFAULT 0",
    );
  }

  const includedCounts = getAllIncludedCounts();
  const updateStmt = db.prepare(
    "UPDATE photo_types SET included_count = ? WHERE code = ? AND (included_count IS NULL OR included_count = 0)",
  );
  Object.entries(includedCounts).forEach(([code, count]) => {
    updateStmt.run(count, code);
  });

  const orderCols = db
    .prepare("PRAGMA table_info(orders)")
    .all()
    .map((c) => c.name);
  const newOrderCols = [
    ["pickup_code", "TEXT"],
    ["picked_up_at", "TEXT"],
    ["tracking_no", "TEXT"],
    ["shipping_company", "TEXT"],
    ["logistics_status", "TEXT DEFAULT 'pending'"],
    ["shipped_at", "TEXT"],
    ["received_at", "TEXT"],
  ];
  newOrderCols.forEach(([col, def]) => {
    if (!orderCols.includes(col)) {
      db.exec(`ALTER TABLE orders ADD COLUMN ${col} ${def}`);
    }
  });

  if (!orderCols.includes("manual_extra_count")) {
    db.exec(
      "ALTER TABLE orders ADD COLUMN manual_extra_count INTEGER NOT NULL DEFAULT 0",
    );
  }
}

module.exports = { db, initSchema };
