'use strict';

const path = require('path');
const express = require('express');
const multer = require('multer');
const { requireAdmin } = require('../middleware/requireAuth');
const { slugify, SLUG_RE } = require('../lib/slugify');
const {
  parseCsv,
  WORK_CSV_REQUIRED,
  normalizeWorkCsvRow,
  validateWorkCoords,
} = require('../lib/csv');
const { resolveUploadsDir } = require('../lib/uploads');

const ARTIST_STATUSES = new Set(['Active', 'Deceased', 'Retired']);
const PICTURE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function blankToNull(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

function artistSelect() {
  return `SELECT id, slug, name, picture_url, origin, based_in, status, short_bio,
                 instagram, website, read_more, created_at, updated_at
          FROM artists`;
}

function workSelect() {
  return `SELECT id, artist_id, name, country, city, lat, lng, created_at, updated_at
          FROM works`;
}

function getArtistOr404(db, id) {
  return db.prepare(`${artistSelect()} WHERE id = ?`).get(Number(id));
}

function listWorksForArtist(db, artistId) {
  return db
    .prepare(`${workSelect()} WHERE artist_id = ? ORDER BY id ASC`)
    .all(Number(artistId));
}

function parseArtistBody(body, existing) {
  const name =
    body && body.name != null
      ? String(body.name).trim()
      : existing
        ? existing.name
        : '';
  let slug =
    body && body.slug != null
      ? String(body.slug).trim().toLowerCase()
      : existing
        ? existing.slug
        : slugify(name);
  if (!slug) slug = slugify(name);

  const statusRaw =
    body && body.status != null
      ? String(body.status).trim()
      : existing
        ? existing.status
        : 'Active';
  const status = ARTIST_STATUSES.has(statusRaw) ? statusRaw : null;

  const picture_url =
    body && Object.prototype.hasOwnProperty.call(body, 'picture_url')
      ? blankToNull(body.picture_url)
      : existing
        ? existing.picture_url
        : null;

  return {
    name,
    slug,
    picture_url,
    origin:
      body && Object.prototype.hasOwnProperty.call(body, 'origin')
        ? blankToNull(body.origin)
        : existing
          ? existing.origin
          : null,
    based_in:
      body && Object.prototype.hasOwnProperty.call(body, 'based_in')
        ? blankToNull(body.based_in)
        : existing
          ? existing.based_in
          : null,
    status,
    short_bio:
      body && body.short_bio != null
        ? String(body.short_bio)
        : existing
          ? existing.short_bio
          : '',
    instagram:
      body && Object.prototype.hasOwnProperty.call(body, 'instagram')
        ? blankToNull(body.instagram)
        : existing
          ? existing.instagram
          : null,
    website:
      body && Object.prototype.hasOwnProperty.call(body, 'website')
        ? blankToNull(body.website)
        : existing
          ? existing.website
          : null,
  };
}

function parseWorkBody(body, existing) {
  const name =
    body && Object.prototype.hasOwnProperty.call(body, 'name')
      ? blankToNull(body.name)
      : existing
        ? existing.name
        : null;
  const country =
    body && body.country != null
      ? String(body.country).trim()
      : existing
        ? existing.country || ''
        : '';
  const city =
    body && body.city != null
      ? String(body.city).trim()
      : existing
        ? existing.city || ''
        : '';

  let lat = existing ? existing.lat : null;
  let lng = existing ? existing.lng : null;
  let latRaw = lat == null ? '' : String(lat);
  let lngRaw = lng == null ? '' : String(lng);

  if (body && Object.prototype.hasOwnProperty.call(body, 'lat')) {
    latRaw = body.lat == null || body.lat === '' ? '' : String(body.lat).trim();
    lat = latRaw === '' ? null : Number(latRaw);
  }
  if (body && Object.prototype.hasOwnProperty.call(body, 'lng')) {
    lngRaw = body.lng == null || body.lng === '' ? '' : String(body.lng).trim();
    lng = lngRaw === '' ? null : Number(lngRaw);
  }

  return { name, country, city, lat, lng, latRaw, lngRaw };
}

function createArtistsRouter(db) {
  const router = express.Router();
  const uploadsDir = resolveUploadsDir();

  const pictureUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        cb(null, path.join(uploadsDir, 'artists'));
      },
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)
          ? ext === '.jpeg'
            ? '.jpg'
            : ext
          : '.jpg';
        cb(null, `artist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${safeExt}`);
      },
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (!PICTURE_MIME.has(file.mimetype)) {
        return cb(new Error('Picture must be JPEG, PNG, WebP, or GIF.'));
      }
      cb(null, true);
    },
  });

  const csvUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const name = String(file.originalname || '').toLowerCase();
      const ok =
        file.mimetype === 'text/csv' ||
        file.mimetype === 'application/vnd.ms-excel' ||
        file.mimetype === 'text/plain' ||
        file.mimetype === 'application/octet-stream' ||
        name.endsWith('.csv') ||
        name.endsWith('.txt');
      if (!ok) return cb(new Error('Upload a CSV file.'));
      cb(null, true);
    },
  });

  // Public list
  router.get('/public', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, slug, name, picture_url, origin, based_in, status, short_bio,
                instagram, website, read_more, created_at, updated_at,
                (SELECT COUNT(*) FROM works w WHERE w.artist_id = artists.id) AS works_count
         FROM artists
         ORDER BY name COLLATE NOCASE ASC, id ASC`
      )
      .all();
    res.json({ items: rows });
  });

  // Public detail by slug
  router.get('/public/:slug', (req, res) => {
    const artist = db
      .prepare(`${artistSelect()} WHERE slug = ?`)
      .get(String(req.params.slug || '').toLowerCase());
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    const works = listWorksForArtist(db, artist.id);
    res.json({ item: artist, works });
  });

  // Admin list
  router.get('/', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT a.id, a.slug, a.name, a.picture_url, a.origin, a.based_in, a.status,
                a.short_bio, a.instagram, a.website, a.created_at, a.updated_at,
                (SELECT COUNT(*) FROM works w WHERE w.artist_id = a.id) AS works_count
         FROM artists a
         ORDER BY a.name COLLATE NOCASE ASC, a.id ASC`
      )
      .all();
    res.json({ items: rows });
  });

  router.get('/:id', requireAdmin, (req, res) => {
    const artist = getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    res.json({ item: artist, works: listWorksForArtist(db, artist.id) });
  });

  router.post('/', requireAdmin, (req, res) => {
    const parsed = parseArtistBody(req.body, null);
    if (!parsed.name) return res.status(400).json({ error: 'Name is required.' });
    if (!parsed.slug || !SLUG_RE.test(parsed.slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be Active, Deceased, or Retired.' });
    }

    try {
      const info = db
        .prepare(
          `INSERT INTO artists
             (slug, name, picture_url, origin, based_in, status, short_bio, instagram, website, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        )
        .run(
          parsed.slug,
          parsed.name,
          parsed.picture_url,
          parsed.origin,
          parsed.based_in,
          parsed.status,
          parsed.short_bio,
          parsed.instagram,
          parsed.website
        );

      const item = getArtistOr404(db, info.lastInsertRowid);
      return res.status(201).json({ item, works: [] });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'An artist with that slug already exists.' });
      }
      throw err;
    }
  });

  router.put('/:id', requireAdmin, (req, res) => {
    const existing = getArtistOr404(db, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Not found.' });

    const parsed = parseArtistBody(req.body, existing);
    if (!parsed.name) return res.status(400).json({ error: 'Name is required.' });
    if (!parsed.slug || !SLUG_RE.test(parsed.slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be Active, Deceased, or Retired.' });
    }

    try {
      db.prepare(
        `UPDATE artists
         SET slug = ?, name = ?, picture_url = ?, origin = ?, based_in = ?, status = ?,
             short_bio = ?, instagram = ?, website = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        parsed.slug,
        parsed.name,
        parsed.picture_url,
        parsed.origin,
        parsed.based_in,
        parsed.status,
        parsed.short_bio,
        parsed.instagram,
        parsed.website,
        existing.id
      );

      const item = getArtistOr404(db, existing.id);
      return res.json({ item, works: listWorksForArtist(db, existing.id) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'An artist with that slug already exists.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, (req, res) => {
    const result = db.prepare(`DELETE FROM artists WHERE id = ?`).run(Number(req.params.id));
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  router.post('/:id/picture', requireAdmin, (req, res) => {
    pictureUpload.single('picture')(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Upload failed.' });
      }
      const artist = getArtistOr404(db, req.params.id);
      if (!artist) return res.status(404).json({ error: 'Not found.' });
      if (!req.file) return res.status(400).json({ error: 'Picture file is required.' });

      const pictureUrl = `/uploads/artists/${req.file.filename}`;
      db.prepare(
        `UPDATE artists SET picture_url = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(pictureUrl, artist.id);

      const item = getArtistOr404(db, artist.id);
      return res.json({ item, works: listWorksForArtist(db, artist.id) });
    });
  });

  router.post('/:id/works', requireAdmin, (req, res) => {
    const artist = getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });

    const parsed = parseWorkBody(req.body, null);
    const coordError = validateWorkCoords(parsed.lat, parsed.lng, parsed.latRaw, parsed.lngRaw);
    if (coordError) return res.status(400).json({ error: coordError });
    if (!parsed.country) return res.status(400).json({ error: 'Country is required.' });
    if (!parsed.city) return res.status(400).json({ error: 'City is required.' });

    const info = db
      .prepare(
        `INSERT INTO works (artist_id, name, country, city, lat, lng, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(artist.id, parsed.name, parsed.country, parsed.city, parsed.lat, parsed.lng);

    const work = db.prepare(`${workSelect()} WHERE id = ?`).get(info.lastInsertRowid);
    return res.status(201).json({ item: work });
  });

  router.put('/:id/works/:workId', requireAdmin, (req, res) => {
    const artist = getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });

    const existing = db
      .prepare(`${workSelect()} WHERE id = ? AND artist_id = ?`)
      .get(Number(req.params.workId), artist.id);
    if (!existing) return res.status(404).json({ error: 'Work not found.' });

    const parsed = parseWorkBody(req.body, existing);
    const coordError = validateWorkCoords(parsed.lat, parsed.lng, parsed.latRaw, parsed.lngRaw);
    if (coordError) return res.status(400).json({ error: coordError });
    if (!parsed.country) return res.status(400).json({ error: 'Country is required.' });
    if (!parsed.city) return res.status(400).json({ error: 'City is required.' });

    db.prepare(
      `UPDATE works
       SET name = ?, country = ?, city = ?, lat = ?, lng = ?, updated_at = datetime('now')
       WHERE id = ? AND artist_id = ?`
    ).run(
      parsed.name,
      parsed.country,
      parsed.city,
      parsed.lat,
      parsed.lng,
      existing.id,
      artist.id
    );

    const work = db.prepare(`${workSelect()} WHERE id = ?`).get(existing.id);
    return res.json({ item: work });
  });

  router.delete('/:id/works/:workId', requireAdmin, (req, res) => {
    const artist = getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });

    const result = db
      .prepare(`DELETE FROM works WHERE id = ? AND artist_id = ?`)
      .run(Number(req.params.workId), artist.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Work not found.' });
    res.json({ ok: true });
  });

  router.post('/:id/works/import', requireAdmin, (req, res) => {
    csvUpload.single('file')(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Upload failed.' });
      }

      const artist = getArtistOr404(db, req.params.id);
      if (!artist) return res.status(404).json({ error: 'Not found.' });
      if (!req.file) return res.status(400).json({ error: 'CSV file is required.' });

      const text = req.file.buffer.toString('utf8');
      const { headers, rows } = parseCsv(text);
      if (!headers.length) {
        return res.status(400).json({ error: 'CSV is empty.' });
      }

      const missing = WORK_CSV_REQUIRED.filter((col) => !headers.includes(col));
      if (missing.length) {
        return res.status(400).json({
          error: `CSV must include columns: name (optional), country, city, lat, lng. Missing: ${missing.join(', ')}.`,
        });
      }

      const insert = db.prepare(
        `INSERT INTO works (artist_id, name, country, city, lat, lng, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
      );

      const errors = [];
      let imported = 0;

      const tx = db.transaction(() => {
        rows.forEach((row, index) => {
          const line = index + 2; // header is line 1
          const parsed = normalizeWorkCsvRow(row);
          if (!parsed.country && !parsed.city && parsed.latRaw === '' && parsed.lngRaw === '' && !parsed.name) {
            return;
          }
          const coordError = validateWorkCoords(
            parsed.lat,
            parsed.lng,
            parsed.latRaw,
            parsed.lngRaw
          );
          if (coordError) {
            errors.push(`Line ${line}: ${coordError}`);
            return;
          }
          if (!parsed.country) {
            errors.push(`Line ${line}: country is required.`);
            return;
          }
          if (!parsed.city) {
            errors.push(`Line ${line}: city is required.`);
            return;
          }
          insert.run(
            artist.id,
            parsed.name,
            parsed.country,
            parsed.city,
            parsed.lat,
            parsed.lng
          );
          imported += 1;
        });

        if (errors.length) {
          const abort = new Error('CSV_VALIDATION');
          abort.errors = errors;
          throw abort;
        }
      });

      try {
        tx();
      } catch (txErr) {
        if (txErr.message === 'CSV_VALIDATION') {
          return res.status(400).json({
            error: 'CSV validation failed; no rows imported.',
            details: txErr.errors.slice(0, 20),
          });
        }
        throw txErr;
      }

      return res.status(201).json({
        imported,
        works: listWorksForArtist(db, artist.id),
      });
    });
  });

  return router;
}

module.exports = { createArtistsRouter, ARTIST_STATUSES };
