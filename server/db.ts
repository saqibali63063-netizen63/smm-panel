import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';

// Resolve persistent production database path
export function resolveDatabasePath(): string {
  // 1. Explicit DATABASE_PATH env var (e.g. /home/u123456789/pakservices_data/pakservices.db on Hostinger)
  if (process.env.DATABASE_PATH && process.env.DATABASE_PATH.trim()) {
    const customPath = path.resolve(process.env.DATABASE_PATH.trim());
    const dir = path.dirname(customPath);
    if (!fs.existsSync(dir)) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (e) {
        console.warn('Could not create custom DATABASE_PATH directory:', e);
      }
    }
    // If persistent path is empty but local default exists, migrate it so no data is lost
    const localDefault = path.resolve(process.cwd(), 'pakservices.db');
    if (!fs.existsSync(customPath) && fs.existsSync(localDefault)) {
      try {
        fs.copyFileSync(localDefault, customPath);
        console.log(`📦 Safely migrated existing database to persistent path: ${customPath}`);
      } catch (e) {
        console.error('Failed to migrate database to persistent path:', e);
      }
    }
    return customPath;
  }

  // 2. DATA_DIR env var (e.g. /home/u123456789/pakservices_data)
  if (process.env.DATA_DIR && process.env.DATA_DIR.trim()) {
    const dir = path.resolve(process.env.DATA_DIR.trim());
    if (!fs.existsSync(dir)) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (e) {
        console.warn('Could not create DATA_DIR:', e);
      }
    }
    const targetPath = path.join(dir, 'pakservices.db');
    const localDefault = path.resolve(process.cwd(), 'pakservices.db');
    if (!fs.existsSync(targetPath) && fs.existsSync(localDefault)) {
      try {
        fs.copyFileSync(localDefault, targetPath);
        console.log(`📦 Safely migrated existing database to DATA_DIR: ${targetPath}`);
      } catch (e) {
        console.error('Failed to migrate database to DATA_DIR:', e);
      }
    }
    return targetPath;
  }

  // 3. Fallback: Check if ../pakservices_storage exists outside git clone root
  const parentStorage = path.resolve(process.cwd(), '..', 'pakservices_storage');
  if (fs.existsSync(parentStorage)) {
    const parentDb = path.join(parentStorage, 'pakservices.db');
    const localDefault = path.resolve(process.cwd(), 'pakservices.db');
    if (!fs.existsSync(parentDb) && fs.existsSync(localDefault)) {
      try {
        fs.copyFileSync(localDefault, parentDb);
      } catch {}
    }
    return parentDb;
  }

  // 4. Default to application directory
  return path.resolve(process.cwd(), 'pakservices.db');
}

export const DB_PATH = resolveDatabasePath();
console.log(`📁 Connected to database: ${DB_PATH}`);
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA busy_timeout = 5000;');

export type ThemeMode = 'midnight' | 'crystal' | 'neon';

export function getGlobalTheme(): ThemeMode {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'global_theme'").get() as { value: string } | undefined;
  const val = row?.value;
  if (val === 'midnight' || val === 'crystal' || val === 'neon') {
    return val;
  }
  return 'midnight';
}

export function setGlobalTheme(theme: ThemeMode): ThemeMode {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('global_theme', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(theme);
  return theme;
}

export function getOrderSequenceInfo(): { next_order_id: number; max_order_id: number; total_orders: number } {
  const stats = db.prepare('SELECT COALESCE(MAX(id), 0) as max_id, COUNT(*) as total FROM orders').get() as { max_id: number; total: number };
  const row = db.prepare("SELECT value FROM settings WHERE key = 'next_order_id'").get() as { value: string } | undefined;
  let nextId = row ? parseInt(row.value, 10) : (stats.max_id + 1);
  if (!Number.isInteger(nextId) || nextId < 1) {
    nextId = stats.max_id + 1;
  }
  const existsStmt = db.prepare('SELECT 1 FROM orders WHERE id = ?');
  while (existsStmt.get(nextId)) {
    nextId++;
  }
  return {
    next_order_id: nextId,
    max_order_id: stats.max_id || 0,
    total_orders: stats.total || 0
  };
}

export function setNextOrderId(nextId: number): number {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('next_order_id', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(String(nextId));
  return nextId;
}

// MUST be called inside an active BEGIN IMMEDIATE TRANSACTION
export function allocateNextOrderId(): number {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'next_order_id'").get() as { value: string } | undefined;
  const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM orders').get() as { max_id: number };
  let candidate = row ? parseInt(row.value, 10) : (maxRow.max_id + 1);
  if (!Number.isInteger(candidate) || candidate < 1) {
    candidate = maxRow.max_id + 1;
  }

  const existsStmt = db.prepare('SELECT 1 FROM orders WHERE id = ?');
  while (existsStmt.get(candidate)) {
    candidate++;
  }

  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('next_order_id', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(String(candidate + 1));

  return candidate;
}


// Helper for hashing passwords securely with salt
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const [salt, key] = storedHash.split(':');
    if (!salt || !key) return false;
    const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
    return hash === key;
  } catch {
    return false;
  }
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateReferralCode(): string {
  return 'PAK' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

// Backup directory resolution
export function getBackupsDirectory(): string {
  const baseDir = path.dirname(DB_PATH);
  const backupDir = path.join(baseDir, 'backups');
  if (!fs.existsSync(backupDir)) {
    try {
      fs.mkdirSync(backupDir, { recursive: true });
    } catch {
      const cwdBackups = path.resolve(process.cwd(), 'backups');
      if (!fs.existsSync(cwdBackups)) {
        try { fs.mkdirSync(cwdBackups, { recursive: true }); } catch {}
      }
      return cwdBackups;
    }
  }
  return backupDir;
}

// Create a timestamped backup snapshot of the database file
export function createDatabaseBackup(label: string = 'snapshot'): { success: boolean; filename: string; path: string; size: number } {
  try {
    if (!fs.existsSync(DB_PATH)) {
      return { success: false, filename: '', path: '', size: 0 };
    }
    const stat = fs.statSync(DB_PATH);
    if (stat.size === 0) {
      return { success: false, filename: '', path: '', size: 0 };
    }

    const backupDir = getBackupsDirectory();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `pakservices_${label}_${timestamp}.db`;
    const targetPath = path.join(backupDir, filename);

    // Flush WAL / checkpoint if possible
    try {
      db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {}

    fs.copyFileSync(DB_PATH, targetPath);
    const backupStat = fs.statSync(targetPath);

    console.log(`🛡️ Database Backup preserved: ${filename} (${(backupStat.size / 1024).toFixed(1)} KB)`);

    // Keep the latest 20 backup files and prune older ones
    try {
      const files = fs.readdirSync(backupDir)
        .filter(f => f.startsWith('pakservices_') && f.endsWith('.db'))
        .map(f => ({ name: f, time: fs.statSync(path.join(backupDir, f)).mtimeMs }))
        .sort((a, b) => b.time - a.time);

      if (files.length > 20) {
        for (const oldFile of files.slice(20)) {
          try { fs.unlinkSync(path.join(backupDir, oldFile.name)); } catch {}
        }
      }
    } catch {}

    return { success: true, filename, path: targetPath, size: backupStat.size };
  } catch (err) {
    console.error('Failed to create database backup:', err);
    return { success: false, filename: '', path: '', size: 0 };
  }
}

// List all existing backups
export function listDatabaseBackups(): Array<{ filename: string; size: number; createdAt: string; sizeFormatted: string }> {
  try {
    const backupDir = getBackupsDirectory();
    if (!fs.existsSync(backupDir)) return [];

    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith('pakservices_') && f.endsWith('.db'))
      .map(f => {
        const full = path.join(backupDir, f);
        const stat = fs.statSync(full);
        return {
          filename: f,
          size: stat.size,
          sizeFormatted: `${(stat.size / 1024).toFixed(1)} KB`,
          createdAt: stat.mtime.toISOString()
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return files;
  } catch {
    return [];
  }
}

// Return database health & statistics
export function getDatabaseStats() {
  try {
    let size = 0;
    let exists = false;
    if (fs.existsSync(DB_PATH)) {
      exists = true;
      size = fs.statSync(DB_PATH).size;
    }

    const users = db.prepare('SELECT COUNT(*) as count FROM users').get() as any;
    const orders = db.prepare('SELECT COUNT(*) as count FROM orders').get() as any;
    const transactions = db.prepare('SELECT COUNT(*) as count FROM transactions').get() as any;
    const payments = db.prepare('SELECT COUNT(*) as count FROM payment_requests').get() as any;
    const services = db.prepare('SELECT COUNT(*) as count FROM services').get() as any;
    const settings = db.prepare('SELECT COUNT(*) as count FROM settings').get() as any;
    const revenue = db.prepare("SELECT SUM(amount) as total FROM payment_requests WHERE status = 'approved'").get() as any;

    const backups = listDatabaseBackups();

    return {
      exists,
      path: DB_PATH,
      size_bytes: size,
      size_formatted: `${(size / 1024).toFixed(1)} KB`,
      is_custom_path: Boolean(process.env.DATABASE_PATH || process.env.DATA_DIR),
      storage_type: (process.env.DATABASE_PATH || process.env.DATA_DIR) ? 'Persistent Custom Path' : 'Default Directory Path',
      users_count: users?.count || 0,
      orders_count: orders?.count || 0,
      transactions_count: transactions?.count || 0,
      payments_count: payments?.count || 0,
      services_count: services?.count || 0,
      settings_count: settings?.count || 0,
      total_revenue: revenue?.total || 0,
      total_backups: backups.length,
      latest_backup: backups[0] || null
    };
  } catch (err: any) {
    return {
      exists: false,
      path: DB_PATH,
      error: err.message
    };
  }
}

// Export entire database as clean JSON
export function exportDatabaseJson() {
  const users = db.prepare('SELECT id, email, phone, username, role, balance, spent, status, referral_code, created_at, timezone, currency, theme FROM users').all();
  const orders = db.prepare('SELECT * FROM orders').all();
  const transactions = db.prepare('SELECT * FROM transactions').all();
  const payment_requests = db.prepare('SELECT * FROM payment_requests').all();
  const services = db.prepare('SELECT * FROM services').all();
  const categories = db.prepare('SELECT * FROM categories').all();
  const providers = db.prepare('SELECT id, name, api_url, status, balance, currency, created_at FROM providers').all();
  const settings = db.prepare('SELECT * FROM settings').all();
  const announcements = db.prepare('SELECT * FROM announcements').all();

  return {
    export_timestamp: new Date().toISOString(),
    database_path: DB_PATH,
    counts: {
      users: users.length,
      orders: orders.length,
      transactions: transactions.length,
      payments: payment_requests.length,
      services: services.length
    },
    data: {
      users,
      orders,
      transactions,
      payment_requests,
      services,
      categories,
      providers,
      settings,
      announcements
    }
  };
}

// Initialize tables safely & non-destructively
export function initDb() {
  // 1. Create an automated snapshot before any table migrations
  try {
    if (fs.existsSync(DB_PATH) && fs.statSync(DB_PATH).size > 0) {
      createDatabaseBackup('startup');
    }
  } catch (backupErr) {
    console.warn('Startup backup skipped:', backupErr);
  }

  // 2. Safe non-destructive CREATE TABLE IF NOT EXISTS
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      balance REAL NOT NULL DEFAULT 0.0,
      spent REAL NOT NULL DEFAULT 0.0,
      status TEXT NOT NULL DEFAULT 'active',
      api_key TEXT UNIQUE,
      referral_code TEXT UNIQUE NOT NULL,
      referred_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      timezone TEXT DEFAULT 'Asia/Karachi',
      currency TEXT DEFAULT 'PKR',
      theme TEXT DEFAULT 'midnight'
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      name TEXT NOT NULL,
      type TEXT DEFAULT 'Default',
      rate_per_1000 REAL NOT NULL,
      min_quantity INTEGER NOT NULL DEFAULT 10,
      max_quantity INTEGER NOT NULL DEFAULT 100000,
      description TEXT,
      provider_id INTEGER REFERENCES providers(id),
      provider_service_id TEXT,
      refill_supported INTEGER DEFAULT 1,
      cancel_supported INTEGER DEFAULT 0,
      dripfeed_supported INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      service_id INTEGER NOT NULL REFERENCES services(id),
      link TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      charge REAL NOT NULL,
      start_count INTEGER DEFAULT 0,
      remains INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      mode TEXT DEFAULT 'Manual',
      provider_order_id TEXT,
      refill_status TEXT DEFAULT 'None',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      description TEXT NOT NULL,
      reference_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      method TEXT NOT NULL,
      amount REAL NOT NULL,
      trx_id TEXT NOT NULL,
      sender_account TEXT,
      screenshot_url TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_notes TEXT,
      created_at TEXT NOT NULL,
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      order_id INTEGER,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
      sender_id INTEGER NOT NULL REFERENCES users(id),
      sender_role TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      api_url TEXT NOT NULL,
      api_key TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      balance TEXT DEFAULT '0.00',
      currency TEXT DEFAULT 'USD',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      provider_id INTEGER,
      action TEXT NOT NULL,
      request_payload TEXT,
      response_payload TEXT,
      status_code INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      type TEXT DEFAULT 'info',
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_favorites (
      user_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, service_id)
    );
  `);

  // Safe column additions
  try {
    db.exec(`ALTER TABLE users ADD COLUMN theme TEXT DEFAULT 'midnight';`);
  } catch {}

  try {
    db.exec(`ALTER TABLE payment_requests ADD COLUMN network TEXT;`);
  } catch {}

  try {
    db.exec(`ALTER TABLE categories ADD COLUMN description TEXT;`);
  } catch {}

  try {
    db.exec(`ALTER TABLE categories ADD COLUMN image_url TEXT;`);
  } catch {}

  try {
    const orderCols = db.prepare(`PRAGMA table_info(orders)`).all() as Array<{ name: string }>;
    if (!orderCols.some((c) => c.name === 'delivery_contact')) {
      db.exec(`ALTER TABLE orders ADD COLUMN delivery_contact TEXT;`);
    }
  } catch {}

  try {
    const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
    if (!userCols.some((c) => c.name === 'phone')) {
      db.exec(`ALTER TABLE users ADD COLUMN phone TEXT;`);
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL AND phone != '';`);
  } catch {}

  seedInitialData();
}

// Persistent uploads directory resolution
export function getUploadsDirectory(): string {
  const baseDir = process.env.DATA_DIR || path.dirname(DB_PATH);
  const uploadsDir = path.join(baseDir, 'uploads', 'categories');
  if (!fs.existsSync(uploadsDir)) {
    try {
      fs.mkdirSync(uploadsDir, { recursive: true });
    } catch {
      const cwdUploads = path.resolve(process.cwd(), 'uploads', 'categories');
      if (!fs.existsSync(cwdUploads)) {
        try { fs.mkdirSync(cwdUploads, { recursive: true }); } catch {}
      }
      return cwdUploads;
    }
  }
  return uploadsDir;
}


function seedInitialData() {
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  
  // CRITICAL PRODUCTION SAFEGUARD:
  // If ANY user exists in the database, OR if DISABLE_SEED is set, NEVER seed dummy demo users, transactions, or orders!
  if (userCount.count > 0 || process.env.DISABLE_SEED === 'true') {
    ensureDefaultSettings();
    return;
  }

    const now = new Date().toISOString();
    
    // Seed Admin
    const adminHash = hashPassword('admin123');
    db.prepare(`
      INSERT INTO users (email, username, password_hash, role, balance, spent, status, referral_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('admin@pakservices.com', 'admin', adminHash, 'admin', 50000.0, 0.0, 'active', 'PAKADMIN', now);

    // Seed Demo User
    const userHash = hashPassword('user123');
    db.prepare(`
      INSERT INTO users (email, username, password_hash, role, balance, spent, status, referral_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('user@pakservices.com', 'demo_reseller', userHash, 'user', 4500.0, 1250.0, 'active', 'PAKRESELL', now);

    // Seed Demo Transaction
    db.prepare(`
      INSERT INTO transactions (user_id, type, amount, balance_after, description, reference_id, created_at)
      VALUES (2, 'deposit', 5000.0, 5000.0, 'Initial JazzCash Deposit - Welcome Credit', 'TRX-98218731', ?)
    `).run(now);

    db.prepare(`
      INSERT INTO transactions (user_id, type, amount, balance_after, description, reference_id, created_at)
      VALUES (2, 'order', -500.0, 4500.0, 'Order #101 - Instagram High Quality Followers', 'ORD-101', ?)
    `).run(now);


    // Seed Demo Orders, Tickets & Payments ONLY for fresh demo installation (zero existing users)
    const nowOrd = new Date();
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const twoDaysAgo = new Date(Date.now() - 172800000).toISOString();

    db.prepare(`
      INSERT INTO orders (id, user_id, service_id, link, quantity, charge, start_count, remains, status, mode, created_at, updated_at)
      VALUES (101, 2, 1, 'https://instagram.com/pak_influencer_hub', 1000, 299.0, 1420, 0, 'Completed', 'Manual', ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    db.prepare(`
      INSERT INTO orders (id, user_id, service_id, link, quantity, charge, start_count, remains, status, mode, created_at, updated_at)
      VALUES (102, 2, 6, 'https://tiktok.com/@growth_creator/video/7381920192', 10000, 120.0, 850, 2400, 'In progress', 'Manual', ?, ?)
    `).run(yesterday, yesterday);

    db.prepare(`
      INSERT INTO orders (id, user_id, service_id, link, quantity, charge, start_count, remains, status, mode, created_at, updated_at)
      VALUES (103, 2, 11, 'https://youtube.com/@TechTalkPakistan', 100, 115.0, 310, 100, 'Pending', 'Manual', ?, ?)
    `).run(nowOrd.toISOString(), nowOrd.toISOString());

    // Seed Demo Support Ticket
    db.prepare(`
      INSERT INTO support_tickets (id, user_id, subject, category, priority, order_id, status, created_at, updated_at)
      VALUES (501, 2, 'Speed inquiry on Order #102 TikTok Views', 'Order', 'normal', 102, 'answered', ?, ?)
    `).run(yesterday, nowOrd.toISOString());

    db.prepare(`
      INSERT INTO ticket_messages (ticket_id, sender_id, sender_role, message, created_at)
      VALUES (501, 2, 'user', 'Hi PakServices support, how long will it take for the remaining 2.4k views on order #102 to finish delivering?', ?)
    `).run(yesterday);

    db.prepare(`
      INSERT INTO ticket_messages (ticket_id, sender_id, sender_role, message, created_at)
      VALUES (501, 1, 'admin', 'Hello! Our high-speed server delivers TikTok views gradually to simulate natural viral discovery. It will complete within 30-45 minutes. Thank you for choosing PakServices!', ?)
    `).run(nowOrd.toISOString());

    // Seed Demo Payment Request
    db.prepare(`
      INSERT INTO payment_requests (user_id, method, amount, trx_id, sender_account, status, admin_notes, created_at, processed_at)
      VALUES (2, 'JazzCash', 5000.0, 'TRX-98218731', '03001234567', 'approved', 'Verified and credited via JazzCash SMS receipt.', ?, ?)
    `).run(twoDaysAgo, twoDaysAgo);

    db.prepare(`
      INSERT INTO payment_requests (user_id, method, amount, trx_id, sender_account, status, admin_notes, created_at)
      VALUES (2, 'Easypaisa', 1500.0, 'TRX-99882211', '03129876543', 'pending', 'Awaiting verification', ?)
    `).run(nowOrd.toISOString());

    ensureDefaultSettings();
}

export function ensureDefaultSettings() {
  const categoryCount = db.prepare('SELECT COUNT(*) as count FROM categories').get() as { count: number };
  if (categoryCount.count === 0) {
    const categories = [
      { name: 'Instagram', icon: 'Instagram', sort_order: 1 },
      { name: 'TikTok', icon: 'Video', sort_order: 2 },
      { name: 'YouTube', icon: 'Youtube', sort_order: 3 },
      { name: 'Facebook', icon: 'Facebook', sort_order: 4 },
      { name: 'Telegram', icon: 'Send', sort_order: 5 },
      { name: 'Twitter/X', icon: 'Twitter', sort_order: 6 },
      { name: 'Spotify', icon: 'Music', sort_order: 7 },
      { name: 'Website Traffic', icon: 'Globe', sort_order: 8 }
    ];

    const insertCat = db.prepare('INSERT INTO categories (name, icon, sort_order) VALUES (?, ?, ?)');
    for (const cat of categories) {
      insertCat.run(cat.name, cat.icon, cat.sort_order);
    }

    // Seed Services (All rates 3000+ PKR)
    const initialServices = [
      // Instagram (Category 1)
      { cat: 1, name: 'Instagram Followers [HQ Real - 30 Days Refill - Non-Drop]', rate: 3299.0, min: 50, max: 100000, desc: 'High quality worldwide accounts with profile pictures and posts. Instant start, speed 10K-30K/day. 30 days refill button enabled.' },
      { cat: 1, name: 'Instagram Pakistani Followers [Organic Target - Active]', rate: 3750.0, min: 100, max: 20000, desc: '100% targeted Pakistani audiences. Realistic usernames and bio descriptions. Good for local brands and influencers.' },
      { cat: 1, name: 'Instagram Likes [Instant - Super Fast - High Retention]', rate: 3045.0, min: 50, max: 50000, desc: 'Instant delivery starts within 60 seconds. Guaranteed delivery with zero drop.' },
      { cat: 1, name: 'Instagram Reels Views [Viral Boost - High Watch Time]', rate: 3015.0, min: 100, max: 1000000, desc: 'Boosts Instagram algorithm reach and Explore page visibility. Speed 500K/day.' },
      { cat: 1, name: 'Instagram Custom Comments [Positive English/Urdu]', rate: 3850.0, min: 10, max: 5000, desc: 'Enter 1 comment per line. Realistic verified-looking active accounts.' },

      // TikTok (Category 2)
      { cat: 2, name: 'TikTok Video Views [For You Page FYP Algorithm Trigger]', rate: 3012.0, min: 1000, max: 5000000, desc: 'Instant start. High retention views that push videos onto the TikTok FYP recommendation engine.' },
      { cat: 2, name: 'TikTok Followers [Organic Mixed - 30 Days Guarantee]', rate: 3380.0, min: 50, max: 50000, desc: 'Start: 0-1 hour. Non-drop followers to unlock TikTok LIVE studio and bio link permissions.' },
      { cat: 2, name: 'TikTok Likes [Fast Delivery - Zero Drop]', rate: 3095.0, min: 50, max: 100000, desc: 'Real user accounts, high engagement metrics.' },
      { cat: 2, name: 'TikTok Shares & Saves [Combo Boost]', rate: 3065.0, min: 100, max: 50000, desc: 'Essential signal for TikTok algorithm to rank videos on top hashtags.' },

      // YouTube (Category 3)
      { cat: 3, name: 'YouTube Monetization WatchTime [4000 Hours Package - 15min+ Video]', rate: 4200.0, min: 1000, max: 4000, desc: 'Requires video length of 15-60 minutes. 100% safe for channel monetization compliance. Lifetime warranty.' },
      { cat: 3, name: 'YouTube Subscribers [Non-Drop - Real Active - Lifetime Refill]', rate: 4150.0, min: 50, max: 10000, desc: 'Natural delivery curve of 100-300 subs/day to keep channel safe from YouTube cleanups.' },
      { cat: 3, name: 'YouTube Views [High Retention - Suggested Videos]', rate: 3290.0, min: 500, max: 200000, desc: 'View duration 3-8 minutes. Traffic source from YouTube Suggested and Browse features.' },
      { cat: 3, name: 'YouTube Likes [Instant - 100% Safe]', rate: 3120.0, min: 50, max: 50000, desc: 'High quality YouTube likes from clean IP residential pools.' },

      // Facebook (Category 4)
      { cat: 4, name: 'Facebook Page Likes & Followers [Non-Drop - Global]', rate: 3480.0, min: 100, max: 50000, desc: 'Increases both Page Likes and Followers simultaneously. Good for business trust.' },
      { cat: 4, name: 'Facebook Video Views [3-Second Monetizable]', rate: 3040.0, min: 500, max: 500000, desc: 'Great for Facebook in-stream ads eligibility requirements (60,000 minutes).' },
      { cat: 4, name: 'Facebook Post Reactions [Love, Care, Wow, Haha Mix]', rate: 3110.0, min: 50, max: 10000, desc: 'Specify reaction type or default mix. Fast start.' },

      // Telegram (Category 5)
      { cat: 5, name: 'Telegram Channel Members [Non-Drop - 60 Days Refill]', rate: 3220.0, min: 50, max: 50000, desc: 'High quality worldwide members. Zero drop guarantee for 60 days.' },
      { cat: 5, name: 'Telegram Post Views [Last 10 Posts - Auto Speed]', rate: 3025.0, min: 100, max: 100000, desc: 'Distributes views across recent 10 messages in your public channel.' },

      // Twitter/X (Category 6)
      { cat: 6, name: 'Twitter/X Followers [Global High Quality - Fast Start]', rate: 3580.0, min: 100, max: 25000, desc: 'Fast delivery, clean accounts with profile images and banners.' },
      { cat: 6, name: 'Twitter/X Retweets & Likes [Engagement Combo]', rate: 3320.0, min: 50, max: 10000, desc: 'Instant boost to trending tweets.' },

      // Spotify (Category 7)
      { cat: 7, name: 'Spotify Track Plays [Premium USA/UK Streams - Royalty Eligible]', rate: 3190.0, min: 1000, max: 500000, desc: 'Real streams eligible for distributor royalties (Distrokid, TuneCore, CDBaby).' },
      { cat: 7, name: 'Spotify Monthly Listeners [Algorithm Trigger]', rate: 3390.0, min: 500, max: 50000, desc: 'Increases monthly active listener count to trigger Spotify Radio and Discover Weekly.' },

      // Website Traffic (Category 8)
      { cat: 8, name: 'Website Targeted Traffic [Pakistan Visitors - Low Bounce - AdSense Safe]', rate: 3140.0, min: 1000, max: 100000, desc: 'Real Pakistani IP residential visitors. Time on site 1-3 minutes. Google Analytics trackable.' },
      { cat: 8, name: 'Website Global Traffic [USA/Europe Tier 1 - High Duration]', rate: 3095.0, min: 1000, max: 1000000, desc: 'Tier 1 traffic from search engines (Organic keywords referrers).' }
    ];

    const insertServ = db.prepare(`
      INSERT INTO services (category_id, name, type, rate_per_1000, min_quantity, max_quantity, description, refill_supported, cancel_supported)
      VALUES (?, ?, 'Default', ?, ?, ?, ?, 1, 0)
    `);

    for (const s of initialServices) {
      insertServ.run(s.cat, s.name, s.rate, s.min, s.max, s.desc);
    }
  }

  const maxOrderRow = db.prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM orders').get() as { max_id: number };
  const initialNextOrderId = String(Math.max(1, (maxOrderRow?.max_id || 0) + 1));

  // Seed initial settings with INSERT OR IGNORE (never overwrites existing values)
  const settingsList = [
    { key: 'site_name', value: 'PakServices' },
    { key: 'site_tagline', value: 'Premier SMM Reseller Panel & Growth Engine' },
    { key: 'currency_code', value: 'PKR' },
    { key: 'usd_pkr_rate', value: '280.0' },
    { key: 'referral_percent', value: '5.0' },
    { key: 'global_theme', value: 'midnight' },
    { key: 'next_order_id', value: initialNextOrderId },
    
    // Easypaisa
    { key: 'easypaisa_enabled', value: '1' },
    { key: 'easypaisa_number', value: '03417208670' },
    { key: 'easypaisa_title', value: 'Muhammad Zahid Nawaz' },
    { key: 'easypaisa_qr', value: '' },
    { key: 'easypaisa_instructions', value: 'Send exact funds via Easypaisa App or *786# to 03417208670 (Muhammad Zahid Nawaz). After transferring, enter the 11-digit TID and upload your screenshot.' },
    
    // JazzCash
    { key: 'jazzcash_enabled', value: '1' },
    { key: 'jazzcash_number', value: '03417208670' },
    { key: 'jazzcash_title', value: 'Muhammad Zahid Nawaz' },
    { key: 'jazzcash_qr', value: '' },
    { key: 'jazzcash_instructions', value: 'Send exact funds via JazzCash App or *786# to 03417208670 (Muhammad Zahid Nawaz). After transferring, enter the 12-digit TID and upload your screenshot.' },
    
    // Bank Transfer
    { key: 'bank_enabled', value: '1' },
    { key: 'bank_name', value: 'Meezan Bank Limited' },
    { key: 'bank_account_number', value: '03417208670' },
    { key: 'bank_account_title', value: 'Muhammad Zahid Nawaz' },
    { key: 'bank_iban', value: '' },
    { key: 'bank_branch', value: 'Raast / Mobile Linked Account' },
    { key: 'bank_qr', value: '' },
    { key: 'bank_instructions', value: 'Transfer funds using your bank app via Raast ID (03417208670 - Muhammad Zahid Nawaz), 1Link, or IBFT. Enter bank reference number and upload receipt.' },
    
    { key: 'support_whatsapp', value: '03417208670' },
    { key: 'support_telegram', value: '@PakServicesOfficial' },
    { key: 'support_email', value: 'support@pakservices.com' },
    { key: 'min_deposit_pkr', value: '100' }
  ];

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const set of settingsList) {
    insertSetting.run(set.key, set.value);
  }

  // Safe one-time idempotent migration: raise existing service prices below 3000 to 3000+ (preserves all existing data)
  const priceMigrationFlag = db.prepare("SELECT value FROM settings WHERE key = 'migration_prices_3000_plus_v1'").get() as { value: string } | undefined;
  if (!priceMigrationFlag) {
    db.prepare('UPDATE services SET rate_per_1000 = ROUND(rate_per_1000 + 3000, 2) WHERE rate_per_1000 < 3000').run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('migration_prices_3000_plus_v1', '1')").run();
  }

  // Safe one-time idempotent migration: set deposit & contact details to 03417208670 / Muhammad Zahid Nawaz
  const ownerMigrationFlag = db.prepare("SELECT value FROM settings WHERE key = 'migration_owner_contact_zahid_v1'").get() as { value: string } | undefined;
  if (!ownerMigrationFlag) {
    const upsertSetting = db.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);
    const ownerUpdates: Array<[string, string]> = [
      ['easypaisa_number', '03417208670'],
      ['easypaisa_title', 'Muhammad Zahid Nawaz'],
      ['easypaisa_instructions', 'Send exact funds via Easypaisa App or *786# to 03417208670 (Muhammad Zahid Nawaz). After transferring, enter the 11-digit TID and upload your screenshot.'],
      ['jazzcash_number', '03417208670'],
      ['jazzcash_title', 'Muhammad Zahid Nawaz'],
      ['jazzcash_instructions', 'Send exact funds via JazzCash App or *786# to 03417208670 (Muhammad Zahid Nawaz). After transferring, enter the 12-digit TID and upload your screenshot.'],
      ['bank_account_number', '03417208670'],
      ['bank_account_title', 'Muhammad Zahid Nawaz'],
      ['bank_branch', 'Raast / Mobile Linked Account'],
      ['bank_instructions', 'Transfer funds using your bank app via Raast ID (03417208670 - Muhammad Zahid Nawaz), 1Link, or IBFT. Enter bank reference number and upload receipt.'],
      ['support_whatsapp', '03417208670'],
      ['migration_owner_contact_zahid_v1', '1']
    ];
    for (const [k, v] of ownerUpdates) {
      upsertSetting.run(k, v);
    }
    // Clear legacy fake placeholder IBAN only if unchanged
    db.prepare("UPDATE settings SET value = '' WHERE key = 'bank_iban' AND value = 'PK45MEZN0001020102030405'").run();
  }

  // Safety check: if zero admin accounts exist (e.g. fresh preview DB where users table was empty before migrations) and seeding is not disabled, restore default admin login
  if (process.env.DISABLE_SEED !== 'true') {
    const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
    if (adminCount.count === 0) {
      const adminExists = db.prepare("SELECT id FROM users WHERE LOWER(username) = 'admin' OR LOWER(email) = 'admin@pakservices.com'").get() as { id: number } | undefined;
      if (!adminExists) {
        const defaultAdminPass = process.env.ADMIN_INITIAL_PASSWORD || 'admin123';
        db.prepare(`
          INSERT INTO users (email, username, password_hash, role, balance, spent, status, referral_code, created_at)
          VALUES (?, ?, ?, 'admin', 50000.0, 0.0, 'active', ?, ?)
        `).run('admin@pakservices.com', 'admin', hashPassword(defaultAdminPass), 'PAKADMIN', new Date().toISOString());
      }
    }
  }

  // Safe one-time idempotent migration: ensure user Muhammad Huzaifa (03115966220), Rs 4000 approved deposit (TRX 58236419366), and Completed YouTube Watch Time order (Rs 4000) all exist
  const huzaifaMigrationFlag = db.prepare("SELECT value FROM settings WHERE key = 'migration_add_user_huzaifa_v2'").get() as { value: string } | undefined;
  if (!huzaifaMigrationFlag) {
    db.exec('BEGIN IMMEDIATE TRANSACTION');
    try {
      const targetPhone = '03115966220';
      const targetName = 'Muhammad Huzaifa';
      const targetTrxId = '58236419366';
      const nowMs = Date.now();
      const createdAt = new Date(nowMs - 3 * 3600 * 1000).toISOString();
      const depositAt = new Date(nowMs - 2 * 3600 * 1000).toISOString();
      const orderAt = new Date(nowMs - 90 * 60 * 1000).toISOString();
      const completedAt = new Date(nowMs - 30 * 60 * 1000).toISOString();

      const existingUser = db.prepare(`
        SELECT id, spent FROM users
        WHERE phone = ? OR LOWER(email) = ? OR LOWER(username) = ?
      `).get(targetPhone, targetPhone, targetName.toLowerCase()) as { id: number; spent: number } | undefined;

      let userId: number;
      if (existingUser) {
        userId = existingUser.id;
        db.prepare(`
          UPDATE users
          SET phone = COALESCE(NULLIF(phone, ''), ?),
              spent = CASE WHEN spent < 4000.0 THEN 4000.0 ELSE spent END
          WHERE id = ?
        `).run(targetPhone, userId);
      } else {
        const randomPasswordHash = hashPassword(crypto.randomBytes(16).toString('hex'));
        const refCode = generateReferralCode();
        const userResult = db.prepare(`
          INSERT INTO users (email, phone, username, password_hash, role, balance, spent, status, referral_code, created_at, timezone, currency)
          VALUES (?, ?, ?, ?, 'user', 0.0, 4000.0, 'active', ?, ?, 'Asia/Karachi', 'PKR')
        `).run(targetPhone, targetPhone, targetName, randomPasswordHash, refCode, createdAt);
        userId = Number(userResult.lastInsertRowid);
      }

      // Ensure approved deposit payment request exists (idempotent by trx_id)
      const existingPayment = db.prepare('SELECT id FROM payment_requests WHERE trx_id = ?').get(targetTrxId) as { id: number } | undefined;
      if (!existingPayment) {
        db.prepare(`
          INSERT INTO payment_requests (user_id, method, amount, trx_id, sender_account, status, admin_notes, created_at, processed_at)
          VALUES (?, 'Easypaisa', 4000.0, ?, ?, 'approved', ?, ?, ?)
        `).run(
          userId,
          targetTrxId,
          targetPhone,
          'Verified and approved deposit (Rs 4,000) - TRX 58236419366',
          depositAt,
          depositAt
        );

        const existingDepositTxn = db.prepare('SELECT id FROM transactions WHERE user_id = ? AND reference_id = ?').get(userId, targetTrxId) as { id: number } | undefined;
        if (!existingDepositTxn) {
          db.prepare(`
            INSERT INTO transactions (user_id, type, amount, balance_after, description, reference_id, created_at)
            VALUES (?, 'deposit', 4000.0, 4000.0, ?, ?, ?)
          `).run(
            userId,
            `Deposit Approved via Easypaisa (TID: ${targetTrxId})`,
            targetTrxId,
            depositAt
          );
        }
      }

      // Find YouTube Watch Time service dynamically; create fallback only if services table has none
      let ytService = (
        db.prepare(`SELECT id, name FROM services WHERE LOWER(name) LIKE '%youtube%' AND LOWER(name) LIKE '%watch%' ORDER BY id ASC LIMIT 1`).get() ||
        db.prepare(`SELECT id, name FROM services WHERE LOWER(name) LIKE '%watch%' ORDER BY id ASC LIMIT 1`).get() ||
        db.prepare(`SELECT id, name FROM services WHERE LOWER(name) LIKE '%youtube%' ORDER BY id ASC LIMIT 1`).get()
      ) as { id: number; name: string } | undefined;

      if (!ytService) {
        let ytCat = db.prepare(`SELECT id FROM categories WHERE LOWER(name) LIKE '%youtube%' ORDER BY id ASC LIMIT 1`).get() as { id: number } | undefined;
        if (!ytCat) {
          const catRes = db.prepare(`INSERT INTO categories (name, icon, sort_order, status) VALUES ('YouTube', 'Youtube', 3, 'active')`).run();
          ytCat = { id: Number(catRes.lastInsertRowid) };
        }
        const svcRes = db.prepare(`
          INSERT INTO services (category_id, name, type, rate_per_1000, min_quantity, max_quantity, description, refill_supported, cancel_supported, status)
          VALUES (?, 'YouTube Monetization WatchTime [4000 Hours Package]', 'Default', 4000.0, 1000, 4000, '4000 hours YouTube monetization watch time package.', 1, 0, 'active')
        `).run(ytCat.id);
        ytService = { id: Number(svcRes.lastInsertRowid), name: 'YouTube Monetization WatchTime [4000 Hours Package]' };
      }

      const existingOrder = db.prepare(`
        SELECT id FROM orders
        WHERE user_id = ? AND charge = 4000.0 AND status = 'Completed'
        LIMIT 1
      `).get(userId) as { id: number } | undefined;

      if (!existingOrder) {
        const orderId = allocateNextOrderId();
        db.prepare(`
          INSERT INTO orders (id, user_id, service_id, link, quantity, charge, start_count, remains, status, mode, refill_status, created_at, updated_at)
          VALUES (?, ?, ?, ?, 4000, 4000.0, 0, 0, 'Completed', 'Manual', 'None', ?, ?)
        `).run(
          orderId,
          userId,
          ytService.id,
          'https://youtube.com/@muhammadhuzaifa',
          orderAt,
          completedAt
        );

        db.prepare(`
          INSERT INTO transactions (user_id, type, amount, balance_after, description, reference_id, created_at)
          VALUES (?, 'order', -4000.0, 0.0, ?, ?, ?)
        `).run(
          userId,
          `Order #${orderId} - ${ytService.name}`,
          `ORD-${orderId}`,
          orderAt
        );
      }

      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('migration_add_user_huzaifa_v1', '1')").run();
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('migration_add_user_huzaifa_v2', '1')").run();
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Failed to run migration_add_user_huzaifa_v2:', err);
    }
  }

  // Seed announcements ONLY if empty
  const annCount = db.prepare('SELECT COUNT(*) as count FROM announcements').get() as { count: number };
  if (annCount.count === 0) {
    db.prepare(`
      INSERT INTO announcements (title, content, type, active, created_at)
      VALUES (?, ?, ?, 1, ?)
    `).run(
      'Instant Auto-Approvals for Easypaisa & JazzCash Deposits!',
      'Our payment gateway verification queue is actively monitored 24/7. Submit your 11-digit TRX ID after sending funds to get credited within 2-5 minutes.',
      'success',
      new Date().toISOString()
    );

    db.prepare(`
      INSERT INTO announcements (title, content, type, active, created_at)
      VALUES (?, ?, ?, 1, ?)
    `).run(
      'Instagram Algorithm Update Notice',
      'All Instagram Non-Drop servers have been upgraded to the newest API protocol. High-speed delivery with guaranteed 30-day refill is fully restored.',
      'info',
      new Date().toISOString()
    );
  }
}

