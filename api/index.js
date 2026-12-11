'use strict';

/**
 * Vercel serverless entry — exports the Express app.
 * Env vars are injected by Vercel; dotenv is only for local `node` / `vercel dev`.
 */
const path = require('path');

try {
  require('dotenv').config({ path: path.join(__dirname, '..', 'backend', '.env') });
} catch (_err) {
  // Optional when root node_modules are present; Vercel sets process.env directly.
}

const { createApp } = require('../backend/src/app');

let appPromise;

module.exports = async function handler(req, res) {
  if (!appPromise) {
    appPromise = createApp().then(({ app }) => app);
  }
  const app = await appPromise;
  return app(req, res);
};
