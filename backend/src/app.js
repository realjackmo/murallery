'use strict';

const path = require('path');
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const passport = require('passport');

const { createDb, resolveDbPath, usePostgres } = require('./db');
const { configurePassport, googleOAuthEnabled } = require('./auth');
const { requireAdmin } = require('./middleware/requireAuth');
const { createCorsMiddleware } = require('./middleware/cors');
const { createAuthRouter } = require('./routes/auth');
const { createWaitlistRouter, createUnsubscribeHandler } = require('./routes/waitlist');
const { createBlogRouter, createBlogSitemapHandler } = require('./routes/blog');
const { createArtistsRouter } = require('./routes/artists');
const { createPublicArtistsRouter } = require('./routes/publicArtists');
const { createLocationsRouter } = require('./routes/locations');
const { resolveUploadsDir } = require('./lib/uploads');

function assertSessionSecret(isProd) {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === 'change-me-to-a-long-random-string') {
    if (isProd) {
      throw new Error('Set SESSION_SECRET to a strong random value before production use.');
    }
    console.warn('[warn] Using a weak SESSION_SECRET — set a real value in .env');
  }
}

function createSessionStore(db) {
  if (usePostgres()) {
    const PgStore = require('connect-pg-simple')(session);
    // Reuse the app Pool (SSL + pooler settings) and the migrated `session` table.
    const storeOpts = {
      tableName: 'session',
      createTableIfMissing: true,
    };
    if (db && db.pool) {
      storeOpts.pool = db.pool;
    } else {
      const { Pool } = require('pg');
      const { createPgPoolConfig } = require('./db/pg-config');
      storeOpts.pool = new Pool(createPgPoolConfig());
    }
    return new PgStore(storeOpts);
  }
  let SQLiteStore;
  try {
    SQLiteStore = require('connect-sqlite3')(session);
  } catch (err) {
    throw new Error(
      'SQLite sessions require optional dependency connect-sqlite3. ' +
        'Install it locally, or set DATABASE_URL for Postgres sessions. ' +
        `Original error: ${err.message}`
    );
  }
  return new SQLiteStore({
    db: 'sessions.sqlite',
    dir: path.dirname(resolveDbPath()),
  });
}

/**
 * Build the Express app (no listen). Used by local server and Vercel.
 */
async function createApp(options = {}) {
  const isProd = process.env.NODE_ENV === 'production';
  assertSessionSecret(isProd);

  const db = await createDb(options.createDbOptions || {});
  configurePassport(db);

  const app = express();
  const publicDir = path.join(__dirname, 'public');

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "default-src": ["'self'"],
          "script-src": ["'self'", 'https://unpkg.com'],
          "style-src": ["'self'", 'https://fonts.googleapis.com', 'https://unpkg.com', "'unsafe-inline'"],
          "font-src": ["'self'", 'https://fonts.gstatic.com'],
          "img-src": ["'self'", 'data:', 'https:', 'http:'],
          "connect-src": ["'self'", 'https://nominatim.openstreetmap.org'],
          "frame-ancestors": ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(createCorsMiddleware());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());

  app.use(
    session({
      store: createSessionStore(db),
      name: 'murallery.sid',
      secret: process.env.SESSION_SECRET || 'dev-only-insecure-secret',
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isProd,
        maxAge: 1000 * 60 * 60 * 24 * 7,
      },
    })
  );

  app.use(passport.initialize());
  app.use(passport.session());

  const healthHandler = (req, res) => {
    res.json({
      ok: true,
      googleOAuth: googleOAuthEnabled(),
      dialect: db.dialect,
      db: db.dialect === 'postgres' ? 'postgres' : path.basename(resolveDbPath()),
    });
  };
  app.get('/health', healthHandler);
  // Vercel clients often probe /api/health; Express also owns /api/* mounts.
  app.get('/api/health', healthHandler);

  app.use('/auth', createAuthRouter());
  app.use('/api/waitlist', createWaitlistRouter(db));
  app.get('/unsubscribe', createUnsubscribeHandler(db));
  app.use('/api/blog', createBlogRouter(db));
  app.get('/sitemap-blog.xml', createBlogSitemapHandler(db));
  app.use('/api/artists', createArtistsRouter(db));
  const locationsRouter = createLocationsRouter(db);
  app.use('/api/locations', locationsRouter);
  app.use('/api/map/pins', locationsRouter);
  app.use('/artists', createPublicArtistsRouter(db));

  app.get('/login', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated() && req.user && req.user.role === 'admin') {
      const next =
        typeof req.query.next === 'string' && req.query.next.startsWith('/')
          ? req.query.next
          : '/admin';
      return res.redirect(next);
    }
    res.sendFile(path.join(publicDir, 'login.html'));
  });

  app.get('/admin', requireAdmin, (req, res) => {
    res.sendFile(path.join(publicDir, 'admin.html'));
  });

  app.get('/admin/waitlist', requireAdmin, (req, res) => {
    res.sendFile(path.join(publicDir, 'admin-waitlist.html'));
  });

  app.get('/admin/blog', requireAdmin, (req, res) => {
    res.sendFile(path.join(publicDir, 'admin-blog.html'));
  });

  app.get('/admin/artists', requireAdmin, (req, res) => {
    res.sendFile(path.join(publicDir, 'admin-artists.html'));
  });

  app.get('/admin/map', requireAdmin, (req, res) => {
    res.sendFile(path.join(publicDir, 'admin-map.html'));
  });

  app.get('/', (req, res) => {
    if (req.isAuthenticated && req.isAuthenticated() && req.user && req.user.role === 'admin') {
      return res.redirect('/admin');
    }
    res.redirect('/login');
  });

  const uploadsDir = resolveUploadsDir();
  app.use('/uploads', express.static(uploadsDir, { maxAge: isProd ? '1d' : 0 }));
  app.use(express.static(publicDir, { index: false, maxAge: isProd ? '1h' : 0 }));

  app.use((err, req, res, _next) => {
    console.error(err);
    const status = err.status || 500;
    if (req.accepts('json') && !req.accepts('html')) {
      return res.status(status).json({ error: err.message || 'Server error.' });
    }
    res.status(status).send(err.message || 'Server error.');
  });

  return { app, db };
}

module.exports = { createApp, createSessionStore };
