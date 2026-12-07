'use strict';

const DEFAULT_ORIGINS = [
  'https://murallery.com',
  'https://www.murallery.com',
];

function parseAllowedOrigins() {
  const fromEnv = String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  const origins = fromEnv.length ? fromEnv : DEFAULT_ORIGINS.slice();

  if (process.env.NODE_ENV !== 'production') {
    for (const local of ['http://localhost:5500', 'http://127.0.0.1:5500', 'http://localhost:8080', 'http://127.0.0.1:8080']) {
      if (!origins.includes(local)) origins.push(local);
    }
  }

  return origins;
}

function createCorsMiddleware() {
  const allowed = new Set(parseAllowedOrigins());

  return function corsMiddleware(req, res, next) {
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    return next();
  };
}

module.exports = { createCorsMiddleware, parseAllowedOrigins };
