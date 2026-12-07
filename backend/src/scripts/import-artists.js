'use strict';

/**
 * CLI: import/seed artists (+ works + photos) from backend/data/*.csv
 *
 *   npm run import:artists
 *   npm run import:artists -- --force
 *   npm run import:artists -- --csv /path/to.csv --force
 *
 * Default: only seeds when the artists table is empty.
 * --force clears artists (+ cascading works/photos) and re-imports.
 * SEED_WORKS=0 skips works.csv / work_photos.csv.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const { createDb, resolveDbPath, seedArtistsFromCsv } = require('../db');

function parseArgs(argv) {
  return {
    force: argv.includes('--force'),
    csvPath: (() => {
      const idx = argv.indexOf('--csv');
      if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
      return undefined;
    })(),
  };
}

const args = parseArgs(process.argv.slice(2));
const db = createDb({ seedArtists: false });
const result = seedArtistsFromCsv(db, {
  force: args.force,
  csvPath: args.csvPath,
});
const count = db.prepare('SELECT COUNT(*) AS n FROM artists').get().n;
const worksCount = db.prepare('SELECT COUNT(*) AS n FROM works').get().n;
const photosCount = db.prepare('SELECT COUNT(*) AS n FROM work_photos').get().n;
const sample = db
  .prepare(
    `SELECT slug, name, status, external_id
     FROM artists
     ORDER BY id ASC
     LIMIT 5`
  )
  .all();

console.log(`[import:artists] db=${resolveDbPath()}`);
console.log(`[import:artists] result=${JSON.stringify(result)}`);
console.log(`[import:artists] artists_count=${count}`);
console.log(`[import:artists] works_count=${worksCount}`);
console.log(`[import:artists] work_photos_count=${photosCount}`);
console.log(`[import:artists] sample=${JSON.stringify(sample)}`);
db.close();

if (result.seeded === false && result.reason === 'not-empty') {
  console.log('[import:artists] Tip: pass --force to replace existing artists.');
  process.exitCode = 0;
}
