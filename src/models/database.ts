import Database from 'better-sqlite3';
import path from 'path';

let db: Database.Database;

export function getDatabase(): Database.Database {
  if (!db) {
    const dbPath = process.env.DB_PATH || path.join(process.cwd(), 'data', 'ppi.db');
    // Ensure directory exists
    const dir = path.dirname(dbPath);
    require('fs').mkdirSync(dir, { recursive: true });

    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    initializeSchema(db);
  }
  return db;
}

function initializeSchema(db: Database.Database): void {
  db.exec(`
    -- Users
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      external_id TEXT UNIQUE NOT NULL,
      email TEXT,
      metadata TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Products
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      external_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT,
      price REAL NOT NULL DEFAULT 0,
      tags TEXT DEFAULT '[]',
      metadata TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Product relationships (complementary, accessory, etc.)
    CREATE TABLE IF NOT EXISTS product_relationships (
      source_product_id TEXT NOT NULL,
      target_product_id TEXT NOT NULL,
      relationship_type TEXT NOT NULL,
      strength REAL NOT NULL DEFAULT 0.5,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (source_product_id, target_product_id, relationship_type),
      FOREIGN KEY (source_product_id) REFERENCES products(id),
      FOREIGN KEY (target_product_id) REFERENCES products(id)
    );

    -- Category relationships (learned patterns: TV category -> Mounts category)
    CREATE TABLE IF NOT EXISTS category_relationships (
      source_category TEXT NOT NULL,
      target_category TEXT NOT NULL,
      relationship_type TEXT NOT NULL,
      strength REAL NOT NULL DEFAULT 0.5,
      co_purchase_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (source_category, target_category)
    );

    -- Purchases
    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT,
      price REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      purchased_at TEXT NOT NULL DEFAULT (datetime('now')),
      source TEXT NOT NULL DEFAULT 'manual',
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    -- Search events
    CREATE TABLE IF NOT EXISTS search_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      query TEXT NOT NULL,
      category TEXT,
      result_clicked TEXT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now')),
      source TEXT NOT NULL DEFAULT 'manual',
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    -- User interests (computed)
    CREATE TABLE IF NOT EXISTS user_interests (
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      score REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'inferred',
      last_updated TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, category),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    -- Suppressed categories (don't recommend these)
    CREATE TABLE IF NOT EXISTS suppressed_categories (
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      reason TEXT NOT NULL,
      suppressed_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      product_id TEXT,
      PRIMARY KEY (user_id, category),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    -- Campaigns
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      advertiser_id TEXT NOT NULL,
      budget REAL NOT NULL DEFAULT 0,
      spent REAL NOT NULL DEFAULT 0,
      daily_budget_cap REAL NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      targeting_rules TEXT DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Ads
    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      product_id TEXT,
      title TEXT NOT NULL,
      description TEXT,
      image_url TEXT,
      target_url TEXT NOT NULL,
      target_categories TEXT DEFAULT '[]',
      bid REAL NOT NULL DEFAULT 0,
      metadata TEXT DEFAULT '{}',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (campaign_id) REFERENCES campaigns(id)
    );

    -- Ad impressions
    CREATE TABLE IF NOT EXISTS ad_impressions (
      id TEXT PRIMARY KEY,
      ad_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      score REAL NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0,
      impression_at TEXT NOT NULL DEFAULT (datetime('now')),
      clicked INTEGER NOT NULL DEFAULT 0,
      clicked_at TEXT,
      converted INTEGER NOT NULL DEFAULT 0,
      converted_at TEXT,
      FOREIGN KEY (ad_id) REFERENCES ads(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    -- Data sources / integrations
    CREATE TABLE IF NOT EXISTS data_sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      base_url TEXT NOT NULL,
      api_key TEXT,
      headers TEXT DEFAULT '{}',
      poll_interval_ms INTEGER,
      webhook_secret TEXT,
      mappings TEXT DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      last_sync_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Event log (all ingested events for audit)
    CREATE TABLE IF NOT EXISTS event_log (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      data TEXT NOT NULL,
      source TEXT NOT NULL,
      processed INTEGER NOT NULL DEFAULT 0,
      timestamp TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Indexes
    CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases(user_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_category ON purchases(category);
    CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchased_at);
    CREATE INDEX IF NOT EXISTS idx_search_events_user ON search_events(user_id);
    CREATE INDEX IF NOT EXISTS idx_suppressed_user ON suppressed_categories(user_id);
    CREATE INDEX IF NOT EXISTS idx_impressions_user ON ad_impressions(user_id);
    CREATE INDEX IF NOT EXISTS idx_impressions_ad ON ad_impressions(ad_id);
    CREATE INDEX IF NOT EXISTS idx_impressions_date ON ad_impressions(impression_at);
    CREATE INDEX IF NOT EXISTS idx_ads_campaign ON ads(campaign_id);
    CREATE INDEX IF NOT EXISTS idx_ads_active ON ads(active);
    CREATE INDEX IF NOT EXISTS idx_event_log_user ON event_log(user_id);
    CREATE INDEX IF NOT EXISTS idx_event_log_type ON event_log(event_type);
    CREATE INDEX IF NOT EXISTS idx_category_rel_source ON category_relationships(source_category);
    CREATE INDEX IF NOT EXISTS idx_product_rel_source ON product_relationships(source_product_id);
  `);
}

export function closeDatabase(): void {
  if (db) {
    db.close();
  }
}
