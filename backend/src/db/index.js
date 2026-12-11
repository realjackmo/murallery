'use strict';

const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcrypt');

const BCRYPT_ROUNDS = 12;

function resolveSqlitePath() {
  // Lazy require so Vercel/Postgres never loads better-sqlite3.
  return require('./sqlite-client').resolveSqlitePath();
}

function generateUnsubscribeToken() {
  return crypto.randomBytes(24).toString('hex');
}

function usePostgres() {
  return Boolean(process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim());
}

async function tableColumns(db, table) {
  if (db.dialect === 'postgres') {
    const rows = await db.all(
      `SELECT column_name AS name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ?`,
      table
    );
    return rows.map((col) => col.name);
  }
  const rows = await db.all(`PRAGMA table_info(${table})`);
  return rows.map((col) => col.name);
}

async function ensureColumn(db, table, column, definition) {
  const cols = await tableColumns(db, table);
  if (cols.includes(column)) return;
  await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

async function migrateSqlite(db) {
  await db.exec(`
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
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      referrer TEXT,
      unsubscribed INTEGER NOT NULL DEFAULT 0 CHECK (unsubscribed IN (0, 1)),
      unsubscribed_at TEXT,
      unsubscribe_token TEXT UNIQUE,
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

    CREATE TABLE IF NOT EXISTS work_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      credit TEXT,
      source_url TEXT,
      source_name TEXT,
      alt TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      address TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('published', 'draft')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS location_works (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
      work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
      note TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (location_id, work_id)
    );

    CREATE INDEX IF NOT EXISTS idx_waitlist_created ON waitlist_emails(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_blog_published ON blog_posts(published, published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_artists_name ON artists(name COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_works_artist ON works(artist_id);
    CREATE INDEX IF NOT EXISTS idx_work_photos_work ON work_photos(work_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_locations_status ON locations(status, name COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_location_works_location ON location_works(location_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_location_works_work ON location_works(work_id);

  -- One pin per artwork (replaces multi-work locations for the public map).
    CREATE TABLE IF NOT EXISTS map_pins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_id INTEGER NOT NULL UNIQUE REFERENCES works(id) ON DELETE CASCADE,
      place_name TEXT,
      address TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('published', 'draft')),
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_map_pins_status ON map_pins(status);
  `);

  const { migrateLocationsToPins } = require('../lib/migrateLocationsToPins');
  await migrateLocationsToPins(db);

  await ensureColumn(db, 'artists', 'external_id', 'TEXT');
  await ensureColumn(db, 'artists', 'notes', 'TEXT');
  await ensureColumn(db, 'artists', 'picture_credit', 'TEXT');
  await ensureColumn(db, 'artists', 'picture_source_url', 'TEXT');
  await ensureColumn(db, 'artists', 'origin_country', 'TEXT');
  await ensureColumn(db, 'artists', 'based_countries', 'TEXT');

  await ensureColumn(db, 'works', 'external_id', 'TEXT');
  await ensureColumn(db, 'works', 'year', 'TEXT');
  await ensureColumn(db, 'works', 'type', 'TEXT');
  await ensureColumn(db, 'works', 'address', 'TEXT');
  await ensureColumn(db, 'works', 'coords_precision', 'TEXT');
  await ensureColumn(db, 'works', 'status', "TEXT NOT NULL DEFAULT 'Check'");
  await ensureColumn(db, 'works', 'about', 'TEXT');
  await ensureColumn(db, 'works', 'note', 'TEXT');
  await ensureColumn(db, 'works', 'source_url', 'TEXT');

  await ensureColumn(db, 'waitlist_emails', 'utm_source', 'TEXT');
  await ensureColumn(db, 'waitlist_emails', 'utm_medium', 'TEXT');
  await ensureColumn(db, 'waitlist_emails', 'utm_campaign', 'TEXT');
  await ensureColumn(db, 'waitlist_emails', 'referrer', 'TEXT');
  await ensureColumn(db, 'waitlist_emails', 'unsubscribed', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn(db, 'waitlist_emails', 'unsubscribed_at', 'TEXT');
  await ensureColumn(db, 'waitlist_emails', 'unsubscribe_token', 'TEXT');

  await db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_waitlist_unsubscribe_token ON waitlist_emails(unsubscribe_token)'
  );

  const missingTokens = await db.all(
    `SELECT id FROM waitlist_emails
     WHERE unsubscribe_token IS NULL OR unsubscribe_token = ''`
  );
  if (missingTokens.length) {
    await db.transaction(async (tx) => {
      for (const row of missingTokens) {
        await tx
          .prepare(`UPDATE waitlist_emails SET unsubscribe_token = ? WHERE id = ?`)
          .run(generateUnsubscribeToken(), row.id);
      }
    });
  }

  await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_artists_external_id ON artists(external_id)');
  await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_works_external_id ON works(external_id)');
  await db.exec(
    'CREATE INDEX IF NOT EXISTS idx_work_photos_work ON work_photos(work_id, sort_order)'
  );
}

async function backfillUnsubscribeTokens(db) {
  const missingTokens = await db.all(
    `SELECT id FROM waitlist_emails
     WHERE unsubscribe_token IS NULL OR unsubscribe_token = ''`
  );
  if (!missingTokens.length) return;
  await db.transaction(async (tx) => {
    for (const row of missingTokens) {
      await tx
        .prepare(`UPDATE waitlist_emails SET unsubscribe_token = ? WHERE id = ?`)
        .run(generateUnsubscribeToken(), row.id);
    }
  });
}

async function bootstrapAdmin(db) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM users').get();
  const count = Number(row && row.n) || 0;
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
  await db
    .prepare(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES (?, ?, ?, 'admin')`
    )
    .run(email, passwordHash, 'Admin');

  console.log(`[db] Bootstrap admin created for ${email}`);
  return { created: true, email };
}

async function createDb(options = {}) {
  const postgres = usePostgres();
  const db = postgres
    ? require('./postgres-client').openPostgresClient()
    : require('./sqlite-client').openSqliteClient();

  if (postgres) {
    if (options.skipMigrate !== true) {
      await db.migrate();
    }
    await backfillUnsubscribeTokens(db);
  } else {
    await migrateSqlite(db);
  }

  await bootstrapAdmin(db);

  // Lazy-load seeds to avoid circular requires during module init
  const { seedArtistsFromCsv } = require('../lib/seedArtists');
  const { seedBlogFromStatic } = require('../lib/seedBlog');
  const { seedMapPins } = require('../lib/seedMapPins');

  if (options.seedArtists !== false) {
    await seedArtistsFromCsv(db, options.seedArtistsOptions || {});
  }
  if (options.seedBlog !== false) {
    await seedBlogFromStatic(db, options.seedBlogOptions || {});
  }
  if (options.seedMapPins !== false && options.seedLocations !== false) {
    await seedMapPins(db, options.seedMapPinsOptions || options.seedLocationsOptions || {});
  }

  return db;
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
  const db = await createDb();
  if (db.dialect === 'sqlite') {
    console.log(`[db] Ready at ${resolveSqlitePath()} (sqlite)`);
  } else {
    console.log('[db] Ready (postgres via DATABASE_URL)');
  }
  await db.close();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  createDb,
  resolveDbPath: resolveSqlitePath,
  resolveSqlitePath,
  bootstrapAdmin,
  generateUnsubscribeToken,
  usePostgres,
  BCRYPT_ROUNDS,
};
