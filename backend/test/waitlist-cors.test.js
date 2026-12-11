'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

const { parseAllowedOrigins, createCorsMiddleware } = require('../src/middleware/cors');
const { createWaitlistRouter } = require('../src/routes/waitlist');
const { createDb } = require('../src/db');

describe('CORS for public waitlist', () => {
  it('defaults include murallery.com origins in production', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevCors = process.env.CORS_ORIGINS;
    process.env.NODE_ENV = 'production';
    delete process.env.CORS_ORIGINS;

    const origins = parseAllowedOrigins();
    assert.deepEqual(
      origins.filter((o) => o.includes('murallery.com')),
      ['https://murallery.com', 'https://www.murallery.com']
    );

    process.env.NODE_ENV = prevEnv;
    if (prevCors === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = prevCors;
  });

  it('echoes Access-Control-Allow-Origin for murallery.com', async () => {
    const app = express();
    app.use(createCorsMiddleware());
    app.post('/api/waitlist', (_req, res) => res.status(201).json({ ok: true }));

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/waitlist`, {
        method: 'POST',
        headers: {
          Origin: 'https://murallery.com',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ email: 'cors-check@example.com' }),
      });
      assert.equal(res.status, 201);
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://murallery.com');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('POST /api/waitlist', () => {
  let db;
  let server;
  let baseUrl;
  let tmpDir;

  before(async () => {
    process.env.WAITLIST_CHECK_MX = '0';
    delete process.env.RESEND_API_KEY;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-waitlist-'));
    process.env.SQLITE_PATH = path.join(tmpDir, 'test.sqlite');
    process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
    process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
    db = await createDb({ seedArtists: false, seedBlog: false });

    const app = express();
    app.use(express.json());
    app.use('/api/waitlist', createWaitlistRouter(db));
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('stores the email for the admin Email list (source=api)', async () => {
    const email = `dual-submit-${Date.now()}@example.com`;
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.email, email);

    const row = await db
      .prepare(`SELECT email, source, unsubscribe_token FROM waitlist_emails WHERE email = ?`)
      .get(email);
    assert.ok(row);
    assert.equal(row.source, 'api');
    assert.ok(row.unsubscribe_token);
  });

  it('still allows murallery.com CORS when posting with optional utm', async () => {
    const app = express();
    const { createCorsMiddleware } = require('../src/middleware/cors');
    app.use(createCorsMiddleware());
    app.use(express.json());
    app.use('/api/waitlist', createWaitlistRouter(db));

    const corsServer = http.createServer(app);
    await new Promise((resolve) => corsServer.listen(0, '127.0.0.1', resolve));
    const { port } = corsServer.address();
    try {
      const email = `cors-utm-${Date.now()}@example.com`;
      const res = await fetch(`http://127.0.0.1:${port}/api/waitlist`, {
        method: 'POST',
        headers: {
          Origin: 'https://murallery.com',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          email,
          utm: { utm_source: 'home', utm_medium: 'web', utm_campaign: 'waitlist' },
        }),
      });
      assert.equal(res.status, 201);
      assert.equal(res.headers.get('access-control-allow-origin'), 'https://murallery.com');
    } finally {
      await new Promise((resolve) => corsServer.close(resolve));
    }
  });
});
