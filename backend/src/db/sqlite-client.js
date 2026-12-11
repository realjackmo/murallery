'use strict';

const fs = require('fs');
const path = require('path');
const { normalizeParams } = require('./sql');

function resolveSqlitePath() {
  // Vercel filesystem is read-only except /tmp; keep Render/local defaults otherwise.
  const configured =
    process.env.SQLITE_PATH ||
    (process.env.VERCEL ? '/tmp/murallery.sqlite' : './data/murallery.sqlite');
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(__dirname, '..', '..', configured);
}

function loadBetterSqlite3() {
  try {
    // Lazy: never load on the Vercel/Postgres path.
    return require('better-sqlite3');
  } catch (err) {
    throw new Error(
      'SQLite mode requires optional dependency better-sqlite3. ' +
        'Install it locally, or set DATABASE_URL to use Postgres. ' +
        `Original error: ${err.message}`
    );
  }
}

function wrapStatement(stmt) {
  return {
    async get(...args) {
      const p = normalizeParams(args);
      return Array.isArray(p) ? stmt.get(...p) : stmt.get(p);
    },
    async all(...args) {
      const p = normalizeParams(args);
      return Array.isArray(p) ? stmt.all(...p) : stmt.all(p);
    },
    async run(...args) {
      const p = normalizeParams(args);
      const info = Array.isArray(p) ? stmt.run(...p) : stmt.run(p);
      return {
        lastInsertRowid: Number(info.lastInsertRowid),
        changes: Number(info.changes),
      };
    },
  };
}

function openSqliteClient() {
  const Database = loadBetterSqlite3();
  const dbPath = resolveSqlitePath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const client = {
    dialect: 'sqlite',
    driver: db,
    dbPath,
    prepare(sql) {
      return wrapStatement(db.prepare(sql));
    },
    async get(sql, ...args) {
      return wrapStatement(db.prepare(sql)).get(...args);
    },
    async all(sql, ...args) {
      return wrapStatement(db.prepare(sql)).all(...args);
    },
    async run(sql, ...args) {
      return wrapStatement(db.prepare(sql)).run(...args);
    },
    async exec(sql) {
      db.exec(sql);
    },
    async transaction(fn) {
      db.exec('BEGIN');
      try {
        const result = await fn(client);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch (_e) {
          /* ignore */
        }
        throw err;
      }
    },
    async close() {
      db.close();
    },
    _raw: db,
  };

  return client;
}

module.exports = { openSqliteClient, resolveSqlitePath };
