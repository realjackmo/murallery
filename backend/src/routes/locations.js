'use strict';

const express = require('express');
const { requireAdmin } = require('../middleware/requireAuth');
const { slugify, SLUG_RE } = require('../lib/slugify');
const {
  LOCATION_STATUSES,
  setPublicCache,
  sanitizeText,
  validateLatLng,
  formatPublicArtwork,
  formatPublicLocation,
  formatAdminLocation,
} = require('../lib/locationsPublic');

function locationSelect() {
  return `SELECT id, slug, name, description, address, latitude, longitude,
                 status, created_at, updated_at
          FROM locations`;
}

function listArtworksForLocation(db, locationId, { publicOnly = false } = {}) {
  const rows = db
    .prepare(
      `SELECT lw.work_id, lw.note AS link_note, lw.sort_order,
              w.name AS work_name, w.external_id AS work_external_id,
              w.city AS work_city, w.country AS work_country,
              a.name AS artist_name, a.slug AS artist_slug,
              (
                SELECT wp.url FROM work_photos wp
                WHERE wp.work_id = w.id
                ORDER BY wp.sort_order ASC, wp.id ASC
                LIMIT 1
              ) AS photo_url
       FROM location_works lw
       JOIN works w ON w.id = lw.work_id
       JOIN artists a ON a.id = w.artist_id
       WHERE lw.location_id = ?
       ORDER BY lw.sort_order ASC, lw.id ASC`
    )
    .all(Number(locationId));

  if (publicOnly) {
    return rows.map(formatPublicArtwork);
  }

  return rows.map((row) => ({
    id: row.work_id,
    title: row.work_name || 'Untitled',
    artist_name: row.artist_name,
    artist_slug: row.artist_slug,
    image: row.photo_url || null,
    note: row.link_note || null,
    city: row.work_city || null,
    country: row.work_country || null,
    external_id: row.work_external_id || null,
    sort_order: row.sort_order,
  }));
}

function getLocation(db, id) {
  return db.prepare(`${locationSelect()} WHERE id = ?`).get(Number(id));
}

function replaceLocationWorks(db, locationId, artworks) {
  db.prepare(`DELETE FROM location_works WHERE location_id = ?`).run(locationId);
  if (!Array.isArray(artworks) || !artworks.length) return;

  const insert = db.prepare(
    `INSERT INTO location_works (location_id, work_id, note, sort_order)
     VALUES (?, ?, ?, ?)`
  );
  const exists = db.prepare(`SELECT id FROM works WHERE id = ?`);
  const seen = new Set();

  artworks.forEach((entry, index) => {
    const workId =
      typeof entry === 'number' || typeof entry === 'string'
        ? Number(entry)
        : Number(entry && entry.id);
    if (!Number.isInteger(workId) || workId <= 0 || seen.has(workId)) return;
    if (!exists.get(workId)) return;
    seen.add(workId);
    const note =
      entry && typeof entry === 'object' && entry.note != null
        ? sanitizeText(entry.note, 500) || null
        : null;
    insert.run(locationId, workId, note, index);
  });
}

function parseStatus(value, fallback = 'draft') {
  if (value == null || value === '') return fallback;
  if (value === true || value === 1 || value === '1' || value === 'published') {
    return 'published';
  }
  if (value === false || value === 0 || value === '0' || value === 'draft') {
    return 'draft';
  }
  const normalized = String(value).trim().toLowerCase();
  return LOCATION_STATUSES.has(normalized) ? normalized : null;
}

function parseLocationBody(body, existing) {
  const name =
    body && body.name != null
      ? sanitizeText(body.name, 200)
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

  const description =
    body && body.description != null
      ? sanitizeText(body.description, 4000)
      : existing
        ? existing.description || ''
        : '';
  const address =
    body && Object.prototype.hasOwnProperty.call(body, 'address')
      ? body.address == null || body.address === ''
        ? null
        : sanitizeText(body.address, 500)
      : existing
        ? existing.address
        : null;

  const latRaw =
    body && Object.prototype.hasOwnProperty.call(body, 'latitude')
      ? body.latitude
      : body && Object.prototype.hasOwnProperty.call(body, 'lat')
        ? body.lat
        : existing
          ? existing.latitude
          : null;
  const lngRaw =
    body && Object.prototype.hasOwnProperty.call(body, 'longitude')
      ? body.longitude
      : body && Object.prototype.hasOwnProperty.call(body, 'lng')
        ? body.lng
        : existing
          ? existing.longitude
          : null;

  let status = existing ? existing.status : 'draft';
  if (body && Object.prototype.hasOwnProperty.call(body, 'status')) {
    status = parseStatus(body.status, null);
  } else if (body && Object.prototype.hasOwnProperty.call(body, 'published')) {
    status = parseStatus(body.published, null);
  }

  return {
    name,
    slug,
    description,
    address,
    latRaw,
    lngRaw,
    status,
    artworks: body && Object.prototype.hasOwnProperty.call(body, 'artworks')
      ? body.artworks
      : body && Object.prototype.hasOwnProperty.call(body, 'work_ids')
        ? body.work_ids
        : undefined,
  };
}

function createLocationsRouter(db) {
  const router = express.Router();

  router.get('/public', (_req, res) => {
    setPublicCache(res);
    const rows = db
      .prepare(
        `${locationSelect()}
         WHERE status = 'published'
         ORDER BY name COLLATE NOCASE ASC, id ASC`
      )
      .all();
    const items = rows.map((row) =>
      formatPublicLocation(row, listArtworksForLocation(db, row.id, { publicOnly: true }))
    );
    res.json({ items });
  });

  router.get('/public/:slug', (req, res) => {
    const row = db
      .prepare(`${locationSelect()} WHERE slug = ? AND status = 'published'`)
      .get(String(req.params.slug || '').toLowerCase());
    if (!row) return res.status(404).json({ error: 'Not found.' });
    setPublicCache(res);
    res.json({
      item: formatPublicLocation(
        row,
        listArtworksForLocation(db, row.id, { publicOnly: true })
      ),
    });
  });

  router.get('/', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `${locationSelect()}
         ORDER BY datetime(updated_at) DESC, id DESC`
      )
      .all();
    const items = rows.map((row) =>
      formatAdminLocation(row, listArtworksForLocation(db, row.id))
    );
    res.json({ items });
  });

  router.get('/works-options', requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT w.id, w.name, w.external_id, w.city, w.country,
                a.name AS artist_name, a.slug AS artist_slug,
                (
                  SELECT wp.url FROM work_photos wp
                  WHERE wp.work_id = w.id
                  ORDER BY wp.sort_order ASC, wp.id ASC
                  LIMIT 1
                ) AS photo_url
         FROM works w
         JOIN artists a ON a.id = w.artist_id
         ORDER BY a.name COLLATE NOCASE ASC, w.name COLLATE NOCASE ASC, w.id ASC`
      )
      .all();
    res.json({
      items: rows.map((row) => ({
        id: row.id,
        title: row.name || 'Untitled',
        artist_name: row.artist_name,
        artist_slug: row.artist_slug,
        external_id: row.external_id || null,
        city: row.city || null,
        country: row.country || null,
        image: row.photo_url || null,
        label: `${row.artist_name} — ${row.name || row.external_id || `Work #${row.id}`}`,
      })),
    });
  });

  router.get('/:id', requireAdmin, (req, res) => {
    const row = getLocation(db, req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found.' });
    res.json({ item: formatAdminLocation(row, listArtworksForLocation(db, row.id)) });
  });

  router.post('/', requireAdmin, (req, res) => {
    const parsed = parseLocationBody(req.body, null);
    if (!parsed.name) return res.status(400).json({ error: 'Name is required.' });
    if (!parsed.slug || !SLUG_RE.test(parsed.slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be published or draft.' });
    }
    const coords = validateLatLng(parsed.latRaw, parsed.lngRaw);
    if (coords.error) return res.status(400).json({ error: coords.error });

    try {
      const create = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO locations
              (slug, name, description, address, latitude, longitude, status, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          )
          .run(
            parsed.slug,
            parsed.name,
            parsed.description,
            parsed.address,
            coords.latitude,
            coords.longitude,
            parsed.status
          );
        const id = info.lastInsertRowid;
        if (parsed.artworks !== undefined) {
          replaceLocationWorks(db, id, parsed.artworks);
        }
        return id;
      });
      const id = create();
      const item = formatAdminLocation(getLocation(db, id), listArtworksForLocation(db, id));
      return res.status(201).json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'A location with that slug already exists.' });
      }
      throw err;
    }
  });

  router.put('/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const existing = getLocation(db, id);
    if (!existing) return res.status(404).json({ error: 'Not found.' });

    const parsed = parseLocationBody(req.body, existing);
    if (!parsed.name) return res.status(400).json({ error: 'Name is required.' });
    if (!parsed.slug || !SLUG_RE.test(parsed.slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be published or draft.' });
    }
    const coords = validateLatLng(parsed.latRaw, parsed.lngRaw);
    if (coords.error) return res.status(400).json({ error: coords.error });

    try {
      const update = db.transaction(() => {
        db.prepare(
          `UPDATE locations
           SET slug = ?, name = ?, description = ?, address = ?,
               latitude = ?, longitude = ?, status = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          parsed.slug,
          parsed.name,
          parsed.description,
          parsed.address,
          coords.latitude,
          coords.longitude,
          parsed.status,
          id
        );
        if (parsed.artworks !== undefined) {
          replaceLocationWorks(db, id, parsed.artworks);
        }
      });
      update();
      const item = formatAdminLocation(getLocation(db, id), listArtworksForLocation(db, id));
      return res.json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'A location with that slug already exists.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare(`DELETE FROM locations WHERE id = ?`).run(id);
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createLocationsRouter,
  listArtworksForLocation,
  validateLatLng,
  parseStatus,
};
