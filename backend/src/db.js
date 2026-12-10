'use strict';

/** Compatibility entry — `node src/db.js` and `require('./db')`. */
const path = require('path');
const db = require('./db/index');

module.exports = db;

if (require.main === module) {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  db.createDb()
    .then(async (client) => {
      if (client.dialect === 'sqlite') {
        console.log(`[db] Ready at ${db.resolveSqlitePath()} (sqlite)`);
      } else {
        console.log('[db] Ready (postgres via DATABASE_URL)');
      }
      await client.close();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
