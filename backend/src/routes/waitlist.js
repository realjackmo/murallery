'use strict';

const express = require('express');
const { requireAdmin } = require('../middleware/requireAuth');
const { toCsv } = require('../lib/csv');
const { generateUnsubscribeToken } = require('../db');
const { validateWaitlistEmail, normalizeEmail, EMAIL_RE } = require('../lib/emailValidate');
const { createRateLimiter, clientIp } = require('../lib/rateLimit');
const { forwardToFormspree } = require('../lib/formspree');
const { sendWaitlistEmails } = require('../lib/mail');

const UTM_MAX = {
  utm_source: 200,
  utm_medium: 200,
  utm_campaign: 200,
  referrer: 500,
};

function shouldCheckMx() {
  if (process.env.WAITLIST_CHECK_MX === '0') return false;
  if (process.env.WAITLIST_CHECK_MX === '1') return true;
  return process.env.NODE_ENV !== 'test';
}

const WAITLIST_LIST_COLUMNS = `
  id, email, source, notes, created_at,
  utm_source, utm_medium, utm_campaign, referrer,
  unsubscribed, unsubscribed_at, unsubscribe_token
`;

function truncateField(value, maxLen) {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

/**
 * Accept optional `utm` object from POST body. Unknown keys ignored.
 * Also accepts flat top-level utm_* / referrer for convenience.
 */
function extractUtmFields(body) {
  const src =
    body && body.utm && typeof body.utm === 'object' && !Array.isArray(body.utm)
      ? body.utm
      : body || {};

  return {
    utm_source: truncateField(src.utm_source, UTM_MAX.utm_source),
    utm_medium: truncateField(src.utm_medium, UTM_MAX.utm_medium),
    utm_campaign: truncateField(src.utm_campaign, UTM_MAX.utm_campaign),
    referrer: truncateField(src.referrer, UTM_MAX.referrer),
  };
}

function backendBaseUrl() {
  const raw = (process.env.BASE_URL || 'http://localhost:3000').trim();
  return raw.replace(/\/+$/, '') || 'http://localhost:3000';
}

function unsubscribeUrlForToken(token) {
  if (!token) return '';
  return `${backendBaseUrl()}/unsubscribe?token=${encodeURIComponent(token)}`;
}

function isTruthyQuery(value) {
  if (value == null) return false;
  const s = String(value).trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderUnsubscribePage({ title, heading, message, ok }) {
  const siteUrl = (process.env.SITE_URL || 'https://murallery.com').replace(/\/+$/, '');
  const statusClass = ok ? 'ok' : 'error';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · Murallery</title>
  <meta name="robots" content="noindex,nofollow">
  <meta name="theme-color" content="#FF8EC2">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Unbounded:wght@600;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/admin.css">
  <style>
    .unsub-main { padding-block: clamp(48px, 12vw, 96px); }
    .unsub-card {
      max-width: 520px;
      margin-inline: auto;
      background: var(--concrete);
      border: 2px solid var(--ink);
      padding: clamp(28px, 5vw, 40px);
    }
    .unsub-card h1 {
      font-family: Unbounded, sans-serif;
      font-weight: 800;
      font-size: clamp(1.6rem, 4vw, 2rem);
      letter-spacing: -0.03em;
      margin: 0 0 12px;
    }
    .unsub-card p { margin: 0; color: var(--stone); line-height: 1.5; }
    .unsub-card .status { margin-bottom: 8px; font-weight: 600; }
    .unsub-card .status.ok { color: var(--ok); }
    .unsub-card .status.error { color: var(--danger); }
    .unsub-card .home-link {
      display: inline-block;
      margin-top: 24px;
      font-weight: 600;
      text-decoration: underline;
      text-underline-offset: 3px;
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="${escapeHtml(siteUrl)}" aria-label="Murallery">
        <svg viewBox="0 0 100 110" aria-hidden="true">
          <path d="M50 6C29 6 14 21 14 41c0 24 36 55 36 55s36-31 36-55C86 21 71 6 50 6Z" fill="#16161A"/>
          <path d="M34 54V30l16 15 16-15v24" fill="none" stroke="#FF8EC2" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Murallery</span>
      </a>
    </div>
  </header>
  <main class="unsub-main">
    <div class="wrap">
      <div class="unsub-card">
        <p class="status ${statusClass}">${escapeHtml(heading)}</p>
        <h1>${escapeHtml(title)}</h1>
        <p>${escapeHtml(message)}</p>
        <a class="home-link" href="${escapeHtml(siteUrl)}">Back to murallery.com</a>
      </div>
    </div>
  </main>
</body>
</html>`;
}

function createWaitlistRouter(db, options = {}) {
  const router = express.Router();
  const signupLimiter =
    options.rateLimiter || createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
  // Expose for tests that need to reset / inspect this router instance
  router.signupLimiter = signupLimiter;

  // Public signup — homepage POSTs here (validate → store → thank-you email)
  router.post('/', async (req, res, next) => {
    try {
      // Honeypot: bots that fill hidden `_gotcha` get a fake success (no store / no mail)
      const gotcha = req.body && (req.body._gotcha || req.body.gotcha);
      if (typeof gotcha === 'string' && gotcha.trim()) {
        return res.status(200).json({ ok: true });
      }

      const limit = signupLimiter.check(clientIp(req));
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        return res.status(429).json({ error: 'Too many signups from this network. Try again later.' });
      }

      const validated = await validateWaitlistEmail(req.body && req.body.email, {
        checkMx: shouldCheckMx(),
      });
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      const email = validated.email;

      const utm = extractUtmFields(req.body);
      const token = generateUnsubscribeToken();

      let id = null;
      let alreadyExists = false;

      try {
        const info = await db
          .prepare(
            `INSERT INTO waitlist_emails
               (email, source, notes, utm_source, utm_medium, utm_campaign, referrer, unsubscribe_token)
             VALUES (?, 'api', ?, ?, ?, ?, ?, ?)`
          )
          .run(
            email,
            (req.body && req.body.notes) || null,
            utm.utm_source,
            utm.utm_medium,
            utm.utm_campaign,
            utm.referrer,
            token
          );
        id = info.lastInsertRowid;
      } catch (err) {
        if (String(err.message).includes('UNIQUE')) {
          alreadyExists = true;
        } else {
          throw err;
        }
      }

      let unsubscribeToken = token;
      if (alreadyExists) {
        const existing = await db
          .prepare(`SELECT id, unsubscribe_token FROM waitlist_emails WHERE email = ?`)
          .get(email);
        id = existing && existing.id;
        unsubscribeToken = (existing && existing.unsubscribe_token) || token;
      }

      // Thank-you (and optional owner notify) via Resend — never fail the signup
      await sendWaitlistEmails({
        email,
        unsubscribeToken,
        utm,
        alreadyExists,
        notifyOwner: true,
      });

      // Optional Formspree mirror — best-effort only
      if (!alreadyExists) {
        await forwardToFormspree(email);
      }

      if (alreadyExists) {
        return res.status(200).json({ ok: true, email, alreadyExists: true });
      }
      return res.status(201).json({ ok: true, id, email });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/', requireAdmin, async (req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT ${WAITLIST_LIST_COLUMNS}
         FROM waitlist_emails
         ORDER BY datetime(created_at) DESC, id DESC`
      )
      .all();
    res.json({
      items: rows.map((row) => ({
        ...row,
        unsubscribed: Boolean(row.unsubscribed),
      })),
    });
  });

  router.get('/export.csv', requireAdmin, async (req, res, next) => {
    const excludeUnsubscribed = isTruthyQuery(req.query.exclude_unsubscribed);
    const rows =  await db
      .prepare(
        `SELECT email, source, utm_source, utm_medium, utm_campaign, referrer,
                created_at, unsubscribed, unsubscribe_token
         FROM waitlist_emails
         ${excludeUnsubscribed ? 'WHERE unsubscribed = 0' : ''}
         ORDER BY datetime(created_at) DESC, id DESC`
      )
      .all();

    const headers = [
      'email',
      'source',
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'referrer',
      'created_at',
      'unsubscribed',
      'unsubscribe_url',
    ];

    const out = rows.map((row) => ({
      email: row.email || '',
      source: row.source || '',
      utm_source: row.utm_source || '',
      utm_medium: row.utm_medium || '',
      utm_campaign: row.utm_campaign || '',
      referrer: row.referrer || '',
      created_at: row.created_at || '',
      unsubscribed: row.unsubscribed ? '1' : '0',
      unsubscribe_url: unsubscribeUrlForToken(row.unsubscribe_token),
    }));

    const stamp = new Date().toISOString().slice(0, 10);
    const filename = excludeUnsubscribed
      ? `waitlist-emails-active-${stamp}.csv`
      : `waitlist-emails-${stamp}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(toCsv(headers, out));
  });

  router.post('/admin', requireAdmin, async (req, res, next) => {
    const email = normalizeEmail(req.body && req.body.email);
    const source = ['manual', 'formspree', 'import', 'api'].includes(req.body && req.body.source)
      ? req.body.source
      : 'manual';
    const notes = (req.body && req.body.notes) || null;
    const utm = extractUtmFields(req.body);
    const token = generateUnsubscribeToken();

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'A valid email is required.' });
    }

    try {
      const info =  await db
      .prepare(
          `INSERT INTO waitlist_emails
             (email, source, notes, utm_source, utm_medium, utm_campaign, referrer, unsubscribe_token)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          email,
          source,
          notes,
          utm.utm_source,
          utm.utm_medium,
          utm.utm_campaign,
          utm.referrer,
          token
        );

      const item =  await db
      .prepare(`SELECT ${WAITLIST_LIST_COLUMNS} FROM waitlist_emails WHERE id = ?`)
        .get(info.lastInsertRowid);

      return res.status(201).json({
        item: { ...item, unsubscribed: Boolean(item.unsubscribed) },
      });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'That email is already on the waitlist.' });
      }
      throw err;
    }
  });

  router.patch('/:id', requireAdmin, async (req, res, next) => {
    const id = Number(req.params.id);
    const existing = await db.prepare(`SELECT * FROM waitlist_emails WHERE id = ?`).get(id);
    if (!existing) return res.status(404).json({ error: 'Not found.' });

    const email =
      req.body && req.body.email != null
        ? normalizeEmail(req.body.email)
        : existing.email;
    const notes =
      req.body && Object.prototype.hasOwnProperty.call(req.body, 'notes')
        ? req.body.notes
        : existing.notes;
    const source =
      req.body && req.body.source && ['manual', 'formspree', 'import', 'api'].includes(req.body.source)
        ? req.body.source
        : existing.source;

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'A valid email is required.' });
    }

    try {
      await db.prepare(
        `UPDATE waitlist_emails SET email = ?, notes = ?, source = ? WHERE id = ?`
      ).run(email, notes, source, id);

      const item =  await db
      .prepare(`SELECT ${WAITLIST_LIST_COLUMNS} FROM waitlist_emails WHERE id = ?`)
        .get(id);
      return res.json({ item: { ...item, unsubscribed: Boolean(item.unsubscribed) } });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'That email is already on the waitlist.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, async (req, res, next) => {
    const id = Number(req.params.id);
    const result = await db.prepare(`DELETE FROM waitlist_emails WHERE id = ?`).run(id);
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  return router;
}

function createUnsubscribeHandler(db) {
  return async function unsubscribeHandler(req, res, next) {
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!token || token.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(token)) {
      res.status(400).type('html').send(
        renderUnsubscribePage({
          title: 'Invalid link',
          heading: 'Something went wrong',
          message: 'This unsubscribe link is missing or invalid. If you need help, contact Murallery.',
          ok: false,
        })
      );
      return;
    }

    const row =  await db
      .prepare(
        `SELECT id, email, unsubscribed FROM waitlist_emails WHERE unsubscribe_token = ?`
      )
      .get(token);

    if (!row) {
      res.status(404).type('html').send(
        renderUnsubscribePage({
          title: 'Link not found',
          heading: 'Something went wrong',
          message: 'We could not find a waitlist signup for this link. It may already have been removed.',
          ok: false,
        })
      );
      return;
    }

    if (!row.unsubscribed) {
      await db.prepare(
        `UPDATE waitlist_emails
         SET unsubscribed = 1, unsubscribed_at = datetime('now')
         WHERE id = ?`
      ).run(row.id);
    }

    res.status(200).type('html').send(
      renderUnsubscribePage({
        title: "You're unsubscribed",
        heading: 'All set',
        message: `${row.email} has been removed from Murallery waitlist emails. You will not receive further messages from this list.`,
        ok: true,
      })
    );
  };
}

module.exports = {
  createWaitlistRouter,
  createUnsubscribeHandler,
  extractUtmFields,
  backendBaseUrl,
  unsubscribeUrlForToken,
  UTM_MAX,
  createRateLimiter,
};
