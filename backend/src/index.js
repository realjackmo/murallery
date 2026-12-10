'use strict';

const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { createApp } = require('./app');
const { resolveDbPath } = require('./db');
const { googleOAuthEnabled } = require('./auth');

const PORT = Number(process.env.PORT) || 3000;

async function main() {
  const { app, db } = await createApp();
  app.listen(PORT, () => {
    console.log(`Murallery backend listening on http://localhost:${PORT}`);
    console.log(
      db.dialect === 'postgres'
        ? '  DB: postgres (DATABASE_URL)'
        : `  SQLite: ${resolveDbPath()}`
    );
    console.log(`  Google OAuth: ${googleOAuthEnabled() ? 'enabled' : 'disabled'}`);
    console.log(`  Admin UI: http://localhost:${PORT}/admin`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
