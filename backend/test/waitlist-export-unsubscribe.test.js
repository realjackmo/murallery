'use strict';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');
const session = require('express-session');

const { createDb } = require('../src/db');
const {
  createWaitlistRouter,
  createUnsubscribeHandler,
  extractUtmFields,
  UTM_MAX,
} = require('../src/routes/waitlist');

function mockAdmin(req, _res, next) {
  req.isAuthenticated = () => true;
  req.user = { id: 1, email: 'admin@murallery.test', role: 'admin' };
  next();
}

describe('extractUtmFields', () => {
  it('reads nested utm object and ignores unknown keys', () => {
    const fields = extractUtmFields({
      email: 'a@b.com',
      utm: {
        utm_source: 'ig',
        utm_medium: 'social',
        utm_campaign: 'launch',
        referrer: 'https://example.com/x',
        junk: 'nope',
        extra: 123,
      },
    });
    assert.deepEqual(fields, {
      utm_source: 'ig',
      utm_medium: 'social',
      utm_campaign: 'launch',
      referrer: 'https://example.com/x',
    });
  });

  it('truncates long values', () => {
    const long = 'x'.repeat(UTM_MAX.utm_source + 50);
    const fields = extractUtmFields({
      utm: { utm_source: long, referrer: 'y'.repeat(UTM_MAX.referrer + 10) },
    });
    assert.equal(fields.utm_source.length, UTM_MAX.utm_source);
    assert.equal(fields.referrer.length, UTM_MAX.referrer);
  });

  it('returns nulls when utm is missing', () => {
    assert.deepEqual(extractUtmFields({ email: 'a@b.com' }), {
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      referrer: null,
    });
  });
});

describe('waitlist UTM, CSV export, unsubscribe', () => {
  let db;
  let server;
  let baseUrl;
  let tmpDir;
  let waitlistRouter;

  before(async () => {
    process.env.WAITLIST_CHECK_MX = '0';
    delete process.env.RESEND_API_KEY;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-waitlist-export-'));
    process.env.SQLITE_PATH = path.join(tmpDir, 'test.sqlite');
    process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
    process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
    process.env.BASE_URL = 'https://murallery.com';
    db = await createDb({ seedArtists: false, seedBlog: false });

    const app = express();
    app.use(express.json());
    app.use(
      session({
        secret: 'test-secret',
        resave: false,
        saveUninitialized: false,
      })
    );
    app.use(mockAdmin);
    waitlistRouter = createWaitlistRouter(db);
    app.use('/api/waitlist', waitlistRouter);
    app.get('/unsubscribe', createUnsubscribeHandler(db));

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await db.prepare('DELETE FROM waitlist_emails').run();
    if (waitlistRouter && waitlistRouter.signupLimiter) waitlistRouter.signupLimiter.reset();
  });

  it('stores optional utm fields on public signup', async () => {
    const email = `utm-${Date.now()}@example.com`;
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        email,
        utm: {
          utm_source: 'newsletter',
          utm_medium: 'email',
          utm_campaign: 'spring',
          referrer: 'https://murallery.com/?ref=hero',
          unknown: 'ignored',
        },
      }),
    });
    assert.equal(res.status, 201);
    const row = await db
      .prepare(
        `SELECT utm_source, utm_medium, utm_campaign, referrer, unsubscribe_token, unsubscribed
         FROM waitlist_emails WHERE email = ?`
      )
      .get(email);
    assert.equal(row.utm_source, 'newsletter');
    assert.equal(row.utm_medium, 'email');
    assert.equal(row.utm_campaign, 'spring');
    assert.equal(row.referrer, 'https://murallery.com/?ref=hero');
    assert.ok(row.unsubscribe_token && row.unsubscribe_token.length >= 32);
    assert.equal(row.unsubscribed, 0);
  });

  it('accepts payloads without utm (backward compatible)', async () => {
    const email = `plain-${Date.now()}@example.com`;
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(res.status, 201);
    const row = await db.prepare(`SELECT * FROM waitlist_emails WHERE email = ?`).get(email);
    assert.equal(row.utm_source, null);
    assert.ok(row.unsubscribe_token);
  });

  it('dedupes duplicate emails without changing the existing row', async () => {
    const email = `dup-${Date.now()}@example.com`;
    const first = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        utm: { utm_source: 'first' },
      }),
    });
    assert.equal(first.status, 201);
    const tokenBefore = (
      await db
        .prepare(`SELECT unsubscribe_token FROM waitlist_emails WHERE email = ?`)
        .get(email)
    ).unsubscribe_token;

    const second = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        utm: { utm_source: 'second' },
      }),
    });
    assert.equal(second.status, 200);
    const body = await second.json();
    assert.equal(body.alreadyExists, true);

    const rows = await db.prepare(`SELECT * FROM waitlist_emails WHERE email = ?`).all(email);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].utm_source, 'first');
    assert.equal(rows[0].unsubscribe_token, tokenBefore);
  });

  it('exports CSV with required columns and unsubscribe_url', async () => {
    const email = `csv-${Date.now()}@example.com`;
    await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        utm: {
          utm_source: 'ads',
          utm_medium: 'cpc',
          utm_campaign: 'q1',
          referrer: 'https://google.com',
        },
      }),
    });

    const res = await fetch(`${baseUrl}/api/waitlist/export.csv`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/csv/);
    const text = await res.text();
    const lines = text.trim().split('\n');
    assert.equal(
      lines[0],
      'email,source,utm_source,utm_medium,utm_campaign,referrer,created_at,unsubscribed,unsubscribe_url'
    );
    assert.match(lines[1], new RegExp(`^${email},api,ads,cpc,q1,`));
    assert.match(
      lines[1],
      /https:\/\/murallery\.com\/unsubscribe\?token=[a-f0-9]+/
    );
    assert.match(lines[1], /,0,https:/);
  });

  it('can exclude unsubscribed rows from CSV export', async () => {
    const active = `active-${Date.now()}@example.com`;
    const gone = `gone-${Date.now()}@example.com`;
    await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: active }),
    });
    await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: gone }),
    });
    const token = (
      await db
        .prepare(`SELECT unsubscribe_token FROM waitlist_emails WHERE email = ?`)
        .get(gone)
    ).unsubscribe_token;

    const unsub = await fetch(`${baseUrl}/unsubscribe?token=${encodeURIComponent(token)}`);
    assert.equal(unsub.status, 200);

    const all = await (await fetch(`${baseUrl}/api/waitlist/export.csv`)).text();
    assert.match(all, new RegExp(active));
    assert.match(all, new RegExp(gone));

    const filtered = await (
      await fetch(`${baseUrl}/api/waitlist/export.csv?exclude_unsubscribed=1`)
    ).text();
    assert.match(filtered, new RegExp(active));
    assert.equal(filtered.includes(gone), false);
  });

  it('marks email unsubscribed via tokenized GET /unsubscribe', async () => {
    const email = `unsub-${Date.now()}@example.com`;
    await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const token = (
      await db
        .prepare(`SELECT unsubscribe_token FROM waitlist_emails WHERE email = ?`)
        .get(email)
    ).unsubscribe_token;

    const res = await fetch(`${baseUrl}/unsubscribe?token=${encodeURIComponent(token)}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /unsubscribed/i);
    assert.match(html, /Murallery/);
    assert.match(html, new RegExp(email.replace('.', '\\.')));

    const row = await db
      .prepare(`SELECT unsubscribed, unsubscribed_at FROM waitlist_emails WHERE email = ?`)
      .get(email);
    assert.equal(row.unsubscribed, 1);
    assert.ok(row.unsubscribed_at);

    // Idempotent
    const again = await fetch(`${baseUrl}/unsubscribe?token=${encodeURIComponent(token)}`);
    assert.equal(again.status, 200);
  });

  it('admin list includes unsubscribed status', async () => {
    const email = `list-${Date.now()}@example.com`;
    await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const token = (
      await db
        .prepare(`SELECT unsubscribe_token FROM waitlist_emails WHERE email = ?`)
        .get(email)
    ).unsubscribe_token;
    await fetch(`${baseUrl}/unsubscribe?token=${encodeURIComponent(token)}`);

    const res = await fetch(`${baseUrl}/api/waitlist`, {
      headers: { Accept: 'application/json' },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    const item = body.items.find((row) => row.email === email);
    assert.ok(item);
    assert.equal(item.unsubscribed, true);
  });

  it('rejects CSV export without admin session', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/waitlist', createWaitlistRouter(db));
    const locked = http.createServer(app);
    await new Promise((resolve) => locked.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${locked.address().port}/api/waitlist/export.csv`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      assert.equal(res.status, 401);
    } finally {
      await new Promise((resolve) => locked.close(resolve));
    }
  });
});

describe('waitlist migration backfill', () => {
  it('adds UTM/unsubscribe columns and tokens to an existing DB', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-waitlist-migrate-'));
    const dbPath = path.join(tmpDir, 'legacy.sqlite');
    process.env.SQLITE_PATH = dbPath;
    process.env.ADMIN_EMAIL = 'admin@murallery.test';
    process.env.ADMIN_PASSWORD = 'test-admin-password-123';

    const Database = require('better-sqlite3');
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE waitlist_emails (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        source TEXT NOT NULL DEFAULT 'manual',
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO waitlist_emails (email, source) VALUES ('legacy@example.com', 'manual');
    `);
    legacy.close();

    const db = await createDb({ seedArtists: false, seedBlog: false });
    const cols = (await db
      .prepare(`PRAGMA table_info(waitlist_emails)`)
      .all()).map((c) => c.name);
    for (const col of [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'referrer',
      'unsubscribed',
      'unsubscribed_at',
      'unsubscribe_token',
    ]) {
      assert.ok(cols.includes(col), `missing column ${col}`);
    }
    const row = await db
      .prepare(`SELECT unsubscribe_token, unsubscribed FROM waitlist_emails WHERE email = ?`)
      .get('legacy@example.com');
    assert.ok(row.unsubscribe_token);
    assert.equal(row.unsubscribed, 0);
    await db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
