'use strict';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

const { createWaitlistRouter, createRateLimiter } = require('../src/routes/waitlist');
const { createDb } = require('../src/db');
const {
  validateEmailFormat,
  validateWaitlistEmail,
  hasMailDomain,
} = require('../src/lib/emailValidate');
const {
  sendResendEmail,
  sendWaitlistEmails,
  buildSubscriberConfirmation,
  RESEND_ENDPOINT,
} = require('../src/lib/mail');
const { forwardToFormspree } = require('../src/lib/formspree');

describe('email validation', () => {
  it('accepts normal addresses', () => {
    const r = validateEmailFormat('Friend.Name+tag@Gmail.com');
    assert.equal(r.ok, true);
    assert.equal(r.email, 'friend.name+tag@gmail.com');
  });

  it('rejects missing / malformed', () => {
    assert.equal(validateEmailFormat('').ok, false);
    assert.equal(validateEmailFormat('not-an-email').ok, false);
    assert.equal(validateEmailFormat('a@b').ok, false);
    assert.equal(validateEmailFormat('a@b.c').ok, false); // tld too short? c is 1 char
  });

  it('rejects disposable and placeholder domains (strict)', () => {
    assert.match(validateEmailFormat('x@mailinator.com').error, /permanent/i);
    assert.match(validateEmailFormat('x@example.com').error, /real email/i);
  });

  it('allows example.com when strict is off (tests)', () => {
    const r = validateEmailFormat('x@example.com', { strict: false });
    assert.equal(r.ok, true);
  });

  it('MX helper returns true when MX records exist', async () => {
    const ok = await hasMailDomain('gmail.com', {
      resolveMx: async () => [{ exchange: 'aspmx.l.google.com', priority: 1 }],
    });
    assert.equal(ok, true);
  });

  it('MX helper falls back to A record', async () => {
    const ok = await hasMailDomain('nodns.example', {
      resolveMx: async () => {
        const err = new Error('ENODATA');
        err.code = 'ENODATA';
        throw err;
      },
      resolve4: async () => ['1.2.3.4'],
      resolve6: async () => {
        throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
      },
    });
    assert.equal(ok, true);
  });

  it('validateWaitlistEmail rejects unreachable domains', async () => {
    const r = await validateWaitlistEmail('person@no-such-domain.invalid', {
      checkMx: true,
      strict: true,
      dns: {
        resolveMx: async () => {
          throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
        },
        resolve4: async () => {
          throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
        },
        resolve6: async () => {
          throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
        },
      },
    });
    assert.equal(r.ok, false);
    assert.match(r.error, /domain/i);
  });
});

describe('Resend mail helper', () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.MAIL_FROM;
  const prevAdmin = process.env.ADMIN_EMAIL;
  const prevBase = process.env.BASE_URL;

  after(() => {
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.MAIL_FROM;
    else process.env.MAIL_FROM = prevFrom;
    if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdmin;
    if (prevBase === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = prevBase;
  });

  it('skips send when RESEND_API_KEY is unset', async () => {
    delete process.env.RESEND_API_KEY;
    let called = false;
    const result = await sendResendEmail({
      to: 'a@b.com',
      subject: 'x',
      html: '<p>x</p>',
      text: 'x',
      fetchImpl: async () => {
        called = true;
        return { ok: true, json: async () => ({}) };
      },
    });
    assert.equal(result.skipped, true);
    assert.equal(called, false);
  });

  it('POSTs to Resend HTTP API when key is set', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.MAIL_FROM = 'Murallery <hello@murallery.com>';
    let captured;
    const result = await sendResendEmail({
      to: 'friend@example.com',
      subject: 'Hello',
      html: '<p>Hi</p>',
      text: 'Hi',
      fetchImpl: async (url, init) => {
        captured = { url, init };
        return {
          ok: true,
          json: async () => ({ id: 'email_123' }),
        };
      },
    });
    assert.equal(result.skipped, false);
    assert.equal(result.id, 'email_123');
    assert.equal(captured.url, RESEND_ENDPOINT);
    assert.equal(captured.init.method, 'POST');
    assert.match(captured.init.headers.Authorization, /Bearer re_test_key/);
    const body = JSON.parse(captured.init.body);
    assert.equal(body.from, 'Murallery <hello@murallery.com>');
    assert.deepEqual(body.to, ['friend@example.com']);
  });

  it('builds thank-you with unsubscribe link', () => {
    process.env.BASE_URL = 'https://murallery.com';
    const msg = buildSubscriberConfirmation({
      email: 'friend@example.com',
      unsubscribeToken: 'tok_abc',
    });
    assert.match(msg.subject, /thank you/i);
    assert.match(msg.html, /Thank you/i);
    assert.match(msg.html, /unsubscribe\?token=tok_abc/);
    assert.match(msg.headers['List-Unsubscribe'], /unsubscribe\?token=tok_abc/);
  });

  it('sendWaitlistEmails sends thank-you and optional owner notify', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.ADMIN_EMAIL = 'realjackmo@gmail.com';
    process.env.MAIL_FROM = 'Murallery <hello@murallery.com>';
    process.env.BASE_URL = 'https://murallery.com';
    const calls = [];
    const results = await sendWaitlistEmails({
      email: 'friend@example.com',
      unsubscribeToken: 'tok_1',
      utm: { utm_source: 'home' },
      alreadyExists: false,
      notifyOwner: true,
      fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(init.body));
        return { ok: true, json: async () => ({ id: `id_${calls.length}` }) };
      },
    });
    assert.equal(results.confirmation.skipped, false);
    assert.equal(results.notification.skipped, false);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].to, ['friend@example.com']);
    assert.match(calls[0].subject, /thank you/i);
    assert.deepEqual(calls[1].to, ['realjackmo@gmail.com']);
  });
});

describe('Formspree forward (optional)', () => {
  const prev = process.env.FORMSPREE_FORM_ID;
  after(() => {
    if (prev === undefined) delete process.env.FORMSPREE_FORM_ID;
    else process.env.FORMSPREE_FORM_ID = prev;
  });

  it('skips when FORMSPREE_FORM_ID unset', async () => {
    delete process.env.FORMSPREE_FORM_ID;
    const r = await forwardToFormspree('a@b.com', {
      fetchImpl: async () => {
        throw new Error('should not fetch');
      },
    });
    assert.equal(r.skipped, true);
  });

  it('posts to Formspree when configured', async () => {
    process.env.FORMSPREE_FORM_ID = 'mjywnowo';
    let captured;
    const r = await forwardToFormspree('friend@example.com', {
      fetchImpl: async (url, init) => {
        captured = { url, init };
        return { ok: true, text: async () => '' };
      },
    });
    assert.equal(r.ok, true);
    assert.equal(captured.url, 'https://formspree.io/f/mjywnowo');
    assert.match(captured.init.body, /friend%40example\.com/);
  });
});

describe('POST /api/waitlist end-to-end signup', () => {
  let db;
  let server;
  let baseUrl;
  let tmpDir;
  let waitlistRouter;
  const prevMx = process.env.WAITLIST_CHECK_MX;
  const prevKey = process.env.RESEND_API_KEY;
  const prevForm = process.env.FORMSPREE_FORM_ID;

  before(async () => {
    process.env.WAITLIST_CHECK_MX = '0';
    delete process.env.RESEND_API_KEY;
    delete process.env.FORMSPREE_FORM_ID;
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-waitlist-mail-'));
    process.env.SQLITE_PATH = path.join(tmpDir, 'test.sqlite');
    process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
    process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
    db = await createDb({ seedArtists: false, seedBlog: false });

    const app = express();
    app.use(express.json());
    waitlistRouter = createWaitlistRouter(db, {
      rateLimiter: createRateLimiter({ windowMs: 15 * 60 * 1000, max: 8 }),
    });
    app.use('/api/waitlist', waitlistRouter);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => {
    waitlistRouter.signupLimiter.reset();
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevMx === undefined) delete process.env.WAITLIST_CHECK_MX;
    else process.env.WAITLIST_CHECK_MX = prevMx;
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevForm === undefined) delete process.env.FORMSPREE_FORM_ID;
    else process.env.FORMSPREE_FORM_ID = prevForm;
  });

  it('stores email for admin waitlist with created_at', async () => {
    const email = `signup-${Date.now()}@example.com`;
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.ok, true);

    const row = await db
      .prepare(
        `SELECT email, source, created_at, unsubscribe_token FROM waitlist_emails WHERE email = ?`
      )
      .get(email);
    assert.ok(row);
    assert.equal(row.source, 'api');
    assert.ok(row.created_at);
    assert.ok(row.unsubscribe_token);
  });

  it('honeypot returns ok without storing', async () => {
    const email = `bot-${Date.now()}@example.com`;
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, _gotcha: 'spam' }),
    });
    assert.equal(res.status, 200);
    const row = await db.prepare(`SELECT id FROM waitlist_emails WHERE email = ?`).get(email);
    assert.equal(row, undefined);
  });

  it('rejects invalid email with 400', async () => {
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: 'not-valid' }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /valid email/i);
  });

  it('rejects disposable domains', async () => {
    const res = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: 'x@mailinator.com' }),
    });
    assert.equal(res.status, 400);
  });

  it('dedupes without error', async () => {
    const email = `dup-mail-${Date.now()}@example.com`;
    const first = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(first.status, 201);
    const second = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email }),
    });
    assert.equal(second.status, 200);
    const body = await second.json();
    assert.equal(body.alreadyExists, true);
  });

  it('rate-limits repeated posts from same IP', async () => {
    waitlistRouter.signupLimiter.reset();
    for (let i = 0; i < 8; i++) {
      const res = await fetch(`${baseUrl}/api/waitlist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Forwarded-For': '203.0.113.50',
        },
        body: JSON.stringify({ email: `rl-${i}-${Date.now()}@example.com` }),
      });
      assert.equal(res.status, 201);
    }
    const blocked = await fetch(`${baseUrl}/api/waitlist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Forwarded-For': '203.0.113.50',
      },
      body: JSON.stringify({ email: `rl-block-${Date.now()}@example.com` }),
    });
    assert.equal(blocked.status, 429);
  });
});
