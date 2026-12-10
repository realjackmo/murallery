'use strict';

/**
 * Map pins API — one pin per artwork (work).
 * Mounted at /api/locations (legacy path) and /api/map/pins.
 */
const express = require('express');
const { requireAdmin } = require('../middleware/requireAuth');
const {
  PIN_STATUSES,
  setPublicCache,
  sanitizeText,
  validateLatLng,
  applyOverlapOffsets,
  formatPublicPin,
  formatAdminPin,
} = require('../lib/mapPinsPublic');

function pinSelect() {
  return `SELECT p.id, p.work_id, p.place_name, p.address, p.latitude, p.longitude,
                 p.status, p.note, p.created_at, p.updated_at,
                 w.name AS work_name, w.external_id AS work_external_id,
                 w.city AS work_city, w.country AS work_country,
                 a.name AS artist_name, a.slug AS artist_slug,
                 (
                   SELECT wp.url FROM work_photos wp
                   WHERE wp.work_id = w.id
                   ORDER BY wp.sort_order ASC, wp.id ASC
                   LIMIT 1
                 ) AS photo_url
          FROM map_pins p
          JOIN works w ON w.id = p.work_id
          JOIN artists a ON a.id = w.artist_id`;
}

async function getPin(db, id) {
  return await db.prepare(`${pinSelect()} WHERE p.id = ?`).get(Number(id));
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
  return PIN_STATUSES.has(normalized) ? normalized : null;
}

function parsePinBody(body, existing) {
  const workIdRaw =
    body && Object.prototype.hasOwnProperty.call(body, 'work_id')
      ? body.work_id
      : existing
        ? existing.work_id
        : null;
  const workId = workIdRaw == null || workIdRaw === '' ? null : Number(workIdRaw);

  const placeName =
    body && Object.prototype.hasOwnProperty.call(body, 'place_name')
      ? body.place_name == null || body.place_name === ''
        ? null
        : sanitizeText(body.place_name, 200)
      : body && Object.prototype.hasOwnProperty.call(body, 'name')
        ? body.name == null || body.name === ''
          ? null
          : sanitizeText(body.name, 200)
        : existing
          ? existing.place_name
          : null;

  const address =
    body && Object.prototype.hasOwnProperty.call(body, 'address')
      ? body.address == null || body.address === ''
        ? null
        : sanitizeText(body.address, 500)
      : existing
        ? existing.address
        : null;

  const note =
    body && Object.prototype.hasOwnProperty.call(body, 'note')
      ? body.note == null || body.note === ''
        ? null
        : sanitizeText(body.note, 500)
      : existing
        ? existing.note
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

  return { workId, placeName, address, note, latRaw, lngRaw, status };
}

function createLocationsRouter(db) {
  const router = express.Router();

  router.get('/public', async (_req, res, next) => {
    try {
    setPublicCache(res);
    const rows = await db
      .prepare(
        `${pinSelect()}
         WHERE p.status = 'published'
         ORDER BY a.name COLLATE NOCASE ASC, w.name COLLATE NOCASE ASC, p.id ASC`
      )
      .all();
    const items = applyOverlapOffsets(rows.map(formatPublicPin));
    res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get('/public/:id', async (req, res, next) => {
    const row =  await db
      .prepare(`${pinSelect()} WHERE p.id = ? AND p.status = 'published'`)
      .get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Not found.' });
    setPublicCache(res);
    const [item] = applyOverlapOffsets([formatPublicPin(row)]);
    res.json({ item });
  });

  router.get('/', requireAdmin, async (_req, res, next) => {
    const rows =  await db
      .prepare(
        `${pinSelect()}
         ORDER BY datetime(p.updated_at) DESC, p.id DESC`
      )
      .all();
    res.json({ items: rows.map(formatAdminPin) });
  });

  router.get('/works-options', requireAdmin, async (_req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT w.id, w.name, w.external_id, w.city, w.country, w.lat, w.lng, w.address,
                a.name AS artist_name, a.slug AS artist_slug,
                (
                  SELECT wp.url FROM work_photos wp
                  WHERE wp.work_id = w.id
                  ORDER BY wp.sort_order ASC, wp.id ASC
                  LIMIT 1
                ) AS photo_url,
                (
                  SELECT p.id FROM map_pins p WHERE p.work_id = w.id LIMIT 1
                ) AS pin_id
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
        address: row.address || null,
        lat: row.lat,
        lng: row.lng,
        image: row.photo_url || null,
        pin_id: row.pin_id || null,
        has_pin: Boolean(row.pin_id),
        label: `${row.artist_name} — ${row.name || row.external_id || `Work #${row.id}`}`,
      })),
    });
  });

  router.get('/:id', requireAdmin, async (req, res, next) => {
    const row = await getPin(db, req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found.' });
    res.json({ item: formatAdminPin(row) });
  });

  router.post('/', requireAdmin, async (req, res, next) => {
    const parsed = parsePinBody(req.body, null);
    if (!Number.isInteger(parsed.workId) || parsed.workId <= 0) {
      return res.status(400).json({ error: 'work_id is required.' });
    }
    const work = await db.prepare(`SELECT id FROM works WHERE id = ?`).get(parsed.workId);
    if (!work) return res.status(400).json({ error: 'Artwork not found.' });
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be published or draft.' });
    }
    const coords = validateLatLng(parsed.latRaw, parsed.lngRaw);
    if (coords.error) return res.status(400).json({ error: coords.error });

    try {
      const info =  await db
      .prepare(
          `INSERT INTO map_pins
            (work_id, place_name, address, latitude, longitude, status, note, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        )
        .run(
          parsed.workId,
          parsed.placeName,
          parsed.address,
          coords.latitude,
          coords.longitude,
          parsed.status,
          parsed.note
        );
      const item = formatAdminPin(await getPin(db, info.lastInsertRowid));
      return res.status(201).json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'That artwork already has a map pin.' });
      }
      throw err;
    }
  });

  router.put('/:id', requireAdmin, async (req, res, next) => {
    const id = Number(req.params.id);
    const existing = await getPin(db, id);
    if (!existing) return res.status(404).json({ error: 'Not found.' });

    const parsed = parsePinBody(req.body, existing);
    if (!Number.isInteger(parsed.workId) || parsed.workId <= 0) {
      return res.status(400).json({ error: 'work_id is required.' });
    }
    const work = await db.prepare(`SELECT id FROM works WHERE id = ?`).get(parsed.workId);
    if (!work) return res.status(400).json({ error: 'Artwork not found.' });
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be published or draft.' });
    }
    const coords = validateLatLng(parsed.latRaw, parsed.lngRaw);
    if (coords.error) return res.status(400).json({ error: coords.error });

    try {
      await db.prepare(
        `UPDATE map_pins
         SET work_id = ?, place_name = ?, address = ?, latitude = ?, longitude = ?,
             status = ?, note = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        parsed.workId,
        parsed.placeName,
        parsed.address,
        coords.latitude,
        coords.longitude,
        parsed.status,
        parsed.note,
        id
      );
      return res.json({ item: formatAdminPin(await getPin(db, id)) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'That artwork already has a map pin.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, async (req, res, next) => {
    const id = Number(req.params.id);
    const result = await db.prepare(`DELETE FROM map_pins WHERE id = ?`).run(id);
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createLocationsRouter,
  createMapPinsRouter: createLocationsRouter,
  validateLatLng,
  parseStatus,
};
