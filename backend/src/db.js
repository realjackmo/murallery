'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcrypt');
const {
  seedArtistsFromCsv,
  repairArtistReadMoreLinks,
} = require('./lib/seedArtists');

const BCRYPT_ROUNDS = 12;

function tableColumns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((col) => col.name);
}

function ensureColumn(db, table, column, definition) {
  const cols = tableColumns(db, table);
  if (cols.includes(column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function resolveDbPath() {
  const configured = process.env.SQLITE_PATH || './data/murallery.sqlite';
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(__dirname, '..', configured);
}

function openDb() {
  const dbPath = resolveDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      google_id TEXT UNIQUE,
      name TEXT,
      role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS waitlist_emails (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      source TEXT NOT NULL DEFAULT 'manual'
        CHECK (source IN ('manual', 'api', 'formspree', 'import')),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS blog_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      body_format TEXT NOT NULL DEFAULT 'markdown'
        CHECK (body_format IN ('markdown', 'html')),
      published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
      published_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS artists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      picture_url TEXT,
      origin TEXT,
      based_in TEXT,
      status TEXT NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Deceased', 'Retired')),
      short_bio TEXT NOT NULL DEFAULT '',
      instagram TEXT,
      website TEXT,
      read_more TEXT,
      external_id TEXT UNIQUE,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS works (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      name TEXT,
      country TEXT,
      city TEXT,
      lat REAL,
      lng REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_waitlist_created ON waitlist_emails(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_blog_published ON blog_posts(published, published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_artists_name ON artists(name COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_works_artist ON works(artist_id);
  `);

  // Additive columns for DBs created before sheet metadata existed.
  ensureColumn(db, 'artists', 'external_id', 'TEXT');
  ensureColumn(db, 'artists', 'notes', 'TEXT');
  ensureColumn(db, 'artists', 'read_more', 'TEXT');
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_artists_external_id ON artists(external_id)'
  );
}

function bootstrapAdmin(db) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return { created: false };

  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) {
    console.warn(
      '[db] No users yet. Set ADMIN_EMAIL and ADMIN_PASSWORD to bootstrap an admin.'
    );
    return { created: false };
  }

  const passwordHash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  db.prepare(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES (?, ?, ?, 'admin')`
  ).run(email, passwordHash, 'Admin');

  console.log(`[db] Bootstrap admin created for ${email}`);
  return { created: true, email };
}

function createDb(options = {}) {
  const db = openDb();
  bootstrapAdmin(db);
  // Empty artists table → seed from backend/data/artists.csv (Render-friendly).
  if (options.seedArtists !== false) {
    seedArtistsFromCsv(db, options.seedArtistsOptions || {});
  }
  // Fix bios that still embed "Read more: <url>" from the first seed.
  if (options.repairReadMore !== false) {
    repairArtistReadMoreLinks(db);
  }
  return db;
}

if (require.main === module) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  const db = createDb();
  console.log(`[db] Ready at ${resolveDbPath()}`);
  db.close();
}

module.exports = {
  createDb,
  resolveDbPath,
  bootstrapAdmin,
  seedArtistsFromCsv,
  repairArtistReadMoreLinks,
  BCRYPT_ROUNDS,
};
