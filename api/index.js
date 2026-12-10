'use strict';

/**
 * Vercel serverless entry — exports the Express app.
 * Static Pages/Render stay unchanged until DATABASE_URL (+ DNS) cutover.
 */
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', 'backend', '.env') });

const { createApp } = require('../backend/src/app');

let appPromise;

module.exports = async function handler(req, res) {
  if (!appPromise) {
    appPromise = createApp().then(({ app }) => app);
  }
  const app = await appPromise;
  return app(req, res);
};
