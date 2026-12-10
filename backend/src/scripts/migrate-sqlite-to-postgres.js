'use strict';

/**
 * Export SQLite → import Postgres (idempotent upserts by natural keys where possible).
 *
 * Usage:
 *   SQLITE_PATH=./data/murallery.sqlite DATABASE_URL=postgres://... \
 *     node src/scripts/migrate-sqlite-to-postgres.js
 *
 * Options:
 *   --dry-run   Print counts only
 *   --force     Truncate target app tables before import (destructive)
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const { openSqliteClient } = require('../db/sqlite-client');
const { openPostgresClient } = require('../db/postgres-client');

const TABLES = [
  'users',
  'waitlist_emails',
  'blog_posts',
  'artists',
  'works',
  'work_photos',
  'locations',
  'location_works',
  'map_pins',
];

function parseArgs(argv) {
  return {
    dryRun: argv.includes('--dry-run'),
    force: argv.includes('--force'),
  };
}

async function copyTable(sqlite, pg, table, { dryRun }) {
  const rows = await sqlite.all(`SELECT * FROM ${table}`);
  console.log(`[migrate] ${table}: ${rows.length} row(s)`);
  if (dryRun || !rows.length) return rows.length;

  for (const row of rows) {
    const cols = Object.keys(row);
    const placeholders = cols.map(() => '?').join(', ');
    const colList = cols.join(', ');
    // Upsert on primary key id so re-runs are safe.
    const updates = cols
      .filter((c) => c !== 'id')
      .map((c) => `${c} = EXCLUDED.${c}`)
      .join(', ');
    const sql =
      updates.length > 0
        ? `INSERT INTO ${table} (${colList}) VALUES (${placeholders})
           ON CONFLICT (id) DO UPDATE SET ${updates}`
        : `INSERT INTO ${table} (${colList}) VALUES (${placeholders})
           ON CONFLICT (id) DO NOTHING`;
    await pg.run(sql, cols.map((c) => row[c]));
  }
  return rows.length;
}

async function resetSequences(pg) {
  for (const table of TABLES) {
    await pg.exec(
      `SELECT setval(pg_get_serial_sequence('${table}', 'id'),
        COALESCE((SELECT MAX(id) FROM ${table}), 1), true)`
    );
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }

  const sqlite = openSqliteClient();
  const pg = openPostgresClient();
  await pg.migrate();

  if (opts.force && !opts.dryRun) {
    console.warn('[migrate] --force: truncating target tables');
    await pg.exec(
      `TRUNCATE TABLE
        map_pins, location_works, locations, work_photos, works, artists,
        blog_posts, waitlist_emails, users
       RESTART IDENTITY CASCADE`
    );
  }

  let total = 0;
  for (const table of TABLES) {
    try {
      total += await copyTable(sqlite, pg, table, opts);
    } catch (err) {
      if (/no such table/i.test(String(err.message))) {
        console.warn(`[migrate] skip missing sqlite table ${table}`);
        continue;
      }
      throw err;
    }
  }

  if (!opts.dryRun) {
    await resetSequences(pg);
  }

  await sqlite.close();
  await pg.close();
  console.log(
    opts.dryRun
      ? `[migrate] dry-run done (${total} rows counted)`
      : `[migrate] imported ${total} rows into Postgres`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
