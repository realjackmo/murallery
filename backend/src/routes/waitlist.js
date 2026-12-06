'use strict';

const express = require('express');
const { requireAdmin } = require('../middleware/requireAuth');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function createWaitlistRouter(db) {
  const router = express.Router();

  // Public signup endpoint — static site can point here when backend is live
  router.post('/', (req, res) => {
    const email = normalizeEmail(req.body && req.body.email);
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'A valid email is required.' });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO waitlist_emails (email, source, notes)
           VALUES (?, 'api', ?)`
        )
        .run(email, (req.body && req.body.notes) || null);

      return res.status(201).json({
        ok: true,
        id: info.lastInsertRowid,
        email,
      });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(200).json({ ok: true, email, alreadyExists: true });
      }
      throw err;
    }
  });

  router.get('/', requireAdmin, (req, res) => {
    const rows = db
      .prepare(
        `SELECT id, email, source, notes, created_at
         FROM waitlist_emails
         ORDER BY datetime(created_at) DESC, id DESC`
      )
      .all();
    res.json({ items: rows });
  });

  router.post('/admin', requireAdmin, (req, res) => {
    const email = normalizeEmail(req.body && req.body.email);
    const source = ['manual', 'formspree', 'import', 'api'].includes(req.body && req.body.source)
      ? req.body.source
      : 'manual';
    const notes = (req.body && req.body.notes) || null;

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'A valid email is required.' });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO waitlist_emails (email, source, notes)
           VALUES (?, ?, ?)`
        )
        .run(email, source, notes);

      const item = db
        .prepare(`SELECT id, email, source, notes, created_at FROM waitlist_emails WHERE id = ?`)
        .get(info.lastInsertRowid);

      return res.status(201).json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'That email is already on the waitlist.' });
      }
      throw err;
    }
  });

  router.patch('/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare(`SELECT * FROM waitlist_emails WHERE id = ?`).get(id);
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
      db.prepare(
        `UPDATE waitlist_emails SET email = ?, notes = ?, source = ? WHERE id = ?`
      ).run(email, notes, source, id);

      const item = db
        .prepare(`SELECT id, email, source, notes, created_at FROM waitlist_emails WHERE id = ?`)
        .get(id);
      return res.json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'That email is already on the waitlist.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare(`DELETE FROM waitlist_emails WHERE id = ?`).run(id);
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  return router;
}

module.exports = { createWaitlistRouter };
