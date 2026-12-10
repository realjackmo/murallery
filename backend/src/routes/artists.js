'use strict';

const path = require('path');
const express = require('express');
const multer = require('multer');
const { requireAdmin } = require('../middleware/requireAuth');
const { slugify, SLUG_RE } = require('../lib/slugify');
const {
  parseCsv,
  toCsv,
  WORK_CSV_REQUIRED,
  normalizeWorkCsvRow,
  validateWorkCoords,
  WORK_STATUSES,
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
  return `SELECT id, slug, name, picture_url, picture_credit, picture_source_url,
                 origin, based_in, origin_country, based_countries, status, short_bio,
                 instagram, website, external_id, notes, created_at, updated_at
          FROM artists`;
}

function workSelect() {
  return `SELECT id, artist_id, external_id, name, year, type, country, city, address,
                 lat, lng, coords_precision, status, about, note, source_url,
                 created_at, updated_at
          FROM works`;
}

function photoSelect() {
  return `SELECT id, work_id, url, credit, source_url, source_name, alt, sort_order, created_at
          FROM work_photos`;
}

async function getArtistOr404(db, id) {
  return await db.prepare(`${artistSelect()} WHERE id = ?`).get(Number(id));
}

async function listPhotosForWork(db, workId) {
  return await db
      .prepare(`${photoSelect()} WHERE work_id = ? ORDER BY sort_order ASC, id ASC`)
    .all(Number(workId));
}

async function listWorksForArtist(db, artistId) {
  const works = await db
    .prepare(
      `${workSelect()} WHERE artist_id = ? ORDER BY country COLLATE NOCASE ASC, city COLLATE NOCASE ASC, year COLLATE NOCASE ASC, id ASC`
    )
    .all(Number(artistId));
  const out = [];
  for (const work of works) {
    const photos = await listPhotosForWork(db, work.id);
    out.push({
      ...work,
      photos: photos.map((p) => ({
        id: p.id,
        url: p.url,
        credit: p.credit,
        source_url: p.source_url,
        source_name: p.source_name,
        alt: p.alt,
        sort_order: p.sort_order,
      })),
    });
  }
  return out;
}

function publicArtistFields(artist) {
  if (!artist) return artist;
  const {
    notes,
    external_id,
    ...rest
  } = artist;
  return rest;
}

function publicWorkFields(work) {
  if (!work) return work;
  const { note, ...rest } = work;
  return rest;
}

function fieldFromBody(body, key, existing, fallback = null) {
  if (body && Object.prototype.hasOwnProperty.call(body, key)) {
    return blankToNull(body[key]);
  }
  if (existing) return existing[key];
  return fallback;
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

  return {
    name,
    slug,
    picture_url: fieldFromBody(body, 'picture_url', existing, null),
    picture_credit: fieldFromBody(body, 'picture_credit', existing, null),
    picture_source_url: fieldFromBody(body, 'picture_source_url', existing, null),
    origin: fieldFromBody(body, 'origin', existing, null),
    based_in: fieldFromBody(body, 'based_in', existing, null),
    origin_country: fieldFromBody(body, 'origin_country', existing, null),
    based_countries: fieldFromBody(body, 'based_countries', existing, null),
    status,
    short_bio:
      body && body.short_bio != null
        ? String(body.short_bio)
        : existing
          ? existing.short_bio
          : '',
    instagram: fieldFromBody(body, 'instagram', existing, null),
    website: fieldFromBody(body, 'website', existing, null),
  };
}

function parseWorkBody(body, existing) {
  const name = fieldFromBody(body, 'name', existing, null);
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

  let status =
    body && Object.prototype.hasOwnProperty.call(body, 'status')
      ? blankToNull(body.status) || 'Check'
      : existing
        ? existing.status || 'Check'
        : 'Check';
  if (!WORK_STATUSES.has(status)) status = null;

  return {
    name,
    country,
    city,
    lat,
    lng,
    latRaw,
    lngRaw,
    year: fieldFromBody(body, 'year', existing, null),
    type: fieldFromBody(body, 'type', existing, null),
    address: fieldFromBody(body, 'address', existing, null),
    coords_precision: fieldFromBody(body, 'coords_precision', existing, null),
    status,
    about: fieldFromBody(body, 'about', existing, null),
    note: fieldFromBody(body, 'note', existing, null),
    source_url: fieldFromBody(body, 'source_url', existing, null),
    external_id: fieldFromBody(body, 'external_id', existing, null),
  };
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

  const workPhotoUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        const dir = path.join(uploadsDir, 'works');
        require('fs').mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
        const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)
          ? ext === '.jpeg'
            ? '.jpg'
            : ext
          : '.jpg';
        cb(null, `work-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${safeExt}`);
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

  async function getWorkOr404(artistId, workId) {
    return await db
      .prepare(`${workSelect()} WHERE id = ? AND artist_id = ?`)
      .get(Number(workId), Number(artistId));
  }

  // --- CSV exports (admin) — same headers as seed files ---
  router.get('/export/artists.csv', requireAdmin, async (_req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT external_id, name, slug, picture_url, picture_credit, picture_source_url,
                origin, based_in, origin_country, based_countries, status, instagram, website,
                short_bio, notes
         FROM artists ORDER BY external_id ASC, id ASC`
      )
      .all();
    const out = rows.map((r) => {
      const notes = String(r.notes || '');
      const readMore = (notes.match(/^Read more:\s*(.+)$/m) || [])[1] || '';
      const collection = (notes.match(/^Collection:\s*(.+)$/m) || [])[1] || '';
      const handleCheck = (notes.match(/^Handle check:\s*(.+)$/m) || [])[1] || '';
      return {
        'Artist ID': r.external_id || '',
        Artist: r.name || '',
        Slug: r.slug || '',
        Picture: r.picture_url || '',
        'Picture credit': r.picture_credit || '',
        'Picture source': r.picture_source_url || '',
        Origin: r.origin || '',
        'Based in': r.based_in || '',
        'Origin country': r.origin_country || '',
        'Based in country': r.based_countries || '',
        Status: r.status || '',
        Instagram: r.instagram || '',
        Website: r.website || '',
        'Short bio': r.short_bio || '',
        'Read more': readMore,
        Collection: collection,
        'Handle check': handleCheck,
      };
    });
    const headers = [
      'Artist ID', 'Artist', 'Slug', 'Picture', 'Picture credit', 'Picture source',
      'Origin', 'Based in', 'Origin country', 'Based in country', 'Status',
      'Instagram', 'Website', 'Short bio', 'Read more', 'Collection', 'Handle check',
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="artists.csv"');
    res.send(toCsv(headers, out));
  });

  router.get('/export/works.csv', requireAdmin, async (_req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT w.external_id, a.external_id AS artist_external_id, a.name AS artist_name,
                w.name, w.year, w.type, w.country, w.city, w.address, w.lat, w.lng,
                w.coords_precision, w.status, w.about, w.source_url, w.note
         FROM works w
         JOIN artists a ON a.id = w.artist_id
         ORDER BY w.external_id ASC, w.id ASC`
      )
      .all();
    const out = rows.map((r) => ({
      work_ref: r.external_id || '',
      artist_id: r.artist_external_id || '',
      artist: r.artist_name || '',
      name: r.name || '',
      year: r.year || '',
      type: r.type || '',
      country: r.country || '',
      city: r.city || '',
      address: r.address || '',
      lat: r.lat == null ? '' : r.lat,
      lng: r.lng == null ? '' : r.lng,
      precision: r.coords_precision || '',
      status: r.status || '',
      about: r.about || '',
      source: r.source_url || '',
      note: r.note || '',
    }));
    const headers = [
      'work_ref', 'artist_id', 'artist', 'name', 'year', 'type', 'country', 'city',
      'address', 'lat', 'lng', 'precision', 'status', 'about', 'source', 'note',
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="works.csv"');
    res.send(toCsv(headers, out));
  });

  router.get('/export/work_photos.csv', requireAdmin, async (_req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT w.external_id AS work_ref, wp.sort_order, wp.url, wp.credit,
                wp.source_url, wp.source_name, wp.alt, w.name AS work_name
         FROM work_photos wp
         JOIN works w ON w.id = wp.work_id
         ORDER BY w.external_id ASC, wp.sort_order ASC, wp.id ASC`
      )
      .all();
    const out = rows.map((r) => ({
      work_ref: r.work_ref || '',
      sort: r.sort_order,
      picture: r.url || '',
      credit: r.credit || '',
      source: r.source_url || '',
      source_name: r.source_name || '',
      title: r.alt || r.work_name || '',
    }));
    const headers = ['work_ref', 'sort', 'picture', 'credit', 'source', 'source_name', 'title'];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="work_photos.csv"');
    res.send(toCsv(headers, out));
  });

  // Public list
  router.get('/public', (_req, res) => {
    const rows =  await db
      .prepare(
        `SELECT id, slug, name, picture_url, picture_credit, picture_source_url,
                origin, based_in, origin_country, based_countries, status, short_bio,
                instagram, website, created_at, updated_at,
                (SELECT COUNT(*) FROM works w WHERE w.artist_id = artists.id) AS works_count
         FROM artists
         ORDER BY name COLLATE NOCASE ASC, id ASC`
      )
      .all();
    res.json({ items: rows });
  });

  // Public detail by slug
  router.get('/public/:slug', async (req, res, next) => {
    const artist =  await db
      .prepare(
        `SELECT id, slug, name, picture_url, picture_credit, picture_source_url,
                origin, based_in, origin_country, based_countries, status, short_bio,
                instagram, website, created_at, updated_at
         FROM artists WHERE slug = ?`
      )
      .get(String(req.params.slug || '').toLowerCase());
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    const works = (await listWorksForArtist(db, artist.id)).map((w) => {
      const { note, ...rest } = w;
      return rest;
    });
    res.json({ item: artist, works });
  });

  // Admin list
  router.get('/', requireAdmin, async (_req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT a.id, a.slug, a.name, a.picture_url, a.picture_credit, a.picture_source_url,
                a.origin, a.based_in, a.origin_country, a.based_countries, a.status,
                a.short_bio, a.instagram, a.website, a.external_id, a.notes,
                a.created_at, a.updated_at,
                (SELECT COUNT(*) FROM works w WHERE w.artist_id = a.id) AS works_count
         FROM artists a
         ORDER BY a.name COLLATE NOCASE ASC, a.id ASC`
      )
      .all();
    res.json({ items: rows });
  });

  router.get('/:id', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    res.json({ item: artist, works: await listWorksForArtist(db, artist.id) });
  });

  router.post('/', requireAdmin, async (req, res, next) => {
    const parsed = parseArtistBody(req.body, null);
    if (!parsed.name) return res.status(400).json({ error: 'Name is required.' });
    if (!parsed.slug || !SLUG_RE.test(parsed.slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be Active, Deceased, or Retired.' });
    }

    try {
      const info =  await db
      .prepare(
          `INSERT INTO artists
             (slug, name, picture_url, picture_credit, picture_source_url,
              origin, based_in, origin_country, based_countries, status,
              short_bio, instagram, website, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
        )
        .run(
          parsed.slug,
          parsed.name,
          parsed.picture_url,
          parsed.picture_credit,
          parsed.picture_source_url,
          parsed.origin,
          parsed.based_in,
          parsed.origin_country,
          parsed.based_countries,
          parsed.status,
          parsed.short_bio,
          parsed.instagram,
          parsed.website
        );

      const item = await getArtistOr404(db, info.lastInsertRowid);
      return res.status(201).json({ item, works: [] });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'An artist with that slug already exists.' });
      }
      throw err;
    }
  });

  router.put('/:id', requireAdmin, async (req, res, next) => {
    const existing = await getArtistOr404(db, req.params.id);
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
      await db.prepare(
        `UPDATE artists
         SET slug = ?, name = ?, picture_url = ?, picture_credit = ?, picture_source_url = ?,
             origin = ?, based_in = ?, origin_country = ?, based_countries = ?, status = ?,
             short_bio = ?, instagram = ?, website = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        parsed.slug,
        parsed.name,
        parsed.picture_url,
        parsed.picture_credit,
        parsed.picture_source_url,
        parsed.origin,
        parsed.based_in,
        parsed.origin_country,
        parsed.based_countries,
        parsed.status,
        parsed.short_bio,
        parsed.instagram,
        parsed.website,
        existing.id
      );

      const item = await getArtistOr404(db, existing.id);
      return res.json({ item, works: await listWorksForArtist(db, existing.id) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'An artist with that slug already exists.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, async (req, res, next) => {
    const result = await db.prepare(`DELETE FROM artists WHERE id = ?`).run(Number(req.params.id));
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  router.post('/:id/picture', requireAdmin, async (req, res, next) => {
    pictureUpload.single('picture')(req, res, async (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Upload failed.' });
      }
      try {
      const artist = await getArtistOr404(db, req.params.id);
      if (!artist) return res.status(404).json({ error: 'Not found.' });
      if (!req.file) return res.status(400).json({ error: 'Picture file is required.' });

      const pictureUrl = `/uploads/artists/${req.file.filename}`;
      await db.prepare(
        `UPDATE artists SET picture_url = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(pictureUrl, artist.id);

      const item = await getArtistOr404(db, artist.id);
      return res.json({ item, works: await listWorksForArtist(db, artist.id) });
      } catch (uploadErr) {
        return next(uploadErr);
      }
    });
  });

  router.post('/:id/works', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });

    const parsed = parseWorkBody(req.body, null);
    const coordError = validateWorkCoords(parsed.lat, parsed.lng, parsed.latRaw, parsed.lngRaw);
    if (coordError) return res.status(400).json({ error: coordError });
    if (!parsed.country) return res.status(400).json({ error: 'Country is required.' });
    if (!parsed.city) return res.status(400).json({ error: 'City is required.' });
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be Visible, Check, Removed, or Temporary.' });
    }

    const info =  await db
      .prepare(
        `INSERT INTO works (
           artist_id, external_id, name, year, type, country, city, address,
           lat, lng, coords_precision, status, about, note, source_url, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(
        artist.id,
        parsed.external_id,
        parsed.name,
        parsed.year,
        parsed.type,
        parsed.country,
        parsed.city,
        parsed.address,
        parsed.lat,
        parsed.lng,
        parsed.coords_precision,
        parsed.status,
        parsed.about,
        parsed.note,
        parsed.source_url
      );

    const works = await listWorksForArtist(db, artist.id);
    const work = works.find((w) => w.id === Number(info.lastInsertRowid));
    return res.status(201).json({ item: work });
  });

  router.put('/:id/works/:workId', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });

    const existing = await getWorkOr404(artist.id, req.params.workId);
    if (!existing) return res.status(404).json({ error: 'Work not found.' });

    const parsed = parseWorkBody(req.body, existing);
    const coordError = validateWorkCoords(parsed.lat, parsed.lng, parsed.latRaw, parsed.lngRaw);
    if (coordError) return res.status(400).json({ error: coordError });
    if (!parsed.country) return res.status(400).json({ error: 'Country is required.' });
    if (!parsed.city) return res.status(400).json({ error: 'City is required.' });
    if (!parsed.status) {
      return res.status(400).json({ error: 'Status must be Visible, Check, Removed, or Temporary.' });
    }

    await db.prepare(
      `UPDATE works
       SET external_id = ?, name = ?, year = ?, type = ?, country = ?, city = ?, address = ?,
           lat = ?, lng = ?, coords_precision = ?, status = ?, about = ?, note = ?,
           source_url = ?, updated_at = datetime('now')
       WHERE id = ? AND artist_id = ?`
    ).run(
      parsed.external_id,
      parsed.name,
      parsed.year,
      parsed.type,
      parsed.country,
      parsed.city,
      parsed.address,
      parsed.lat,
      parsed.lng,
      parsed.coords_precision,
      parsed.status,
      parsed.about,
      parsed.note,
      parsed.source_url,
      existing.id,
      artist.id
    );

    const works = await listWorksForArtist(db, artist.id);
    const work = works.find((w) => w.id === existing.id);
    return res.json({ item: work });
  });

  router.delete('/:id/works/:workId', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });

    const result =  await db
      .prepare(`DELETE FROM works WHERE id = ? AND artist_id = ?`)
      .run(Number(req.params.workId), artist.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Work not found.' });
    res.json({ ok: true });
  });

  // Work photos
  router.post('/:id/works/:workId/photos', requireAdmin, async (req, res, next) => {
    workPhotoUpload.single('picture')(req, res, async (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Upload failed.' });
      }
      try {
      const artist = await getArtistOr404(db, req.params.id);
      if (!artist) return res.status(404).json({ error: 'Not found.' });
      const work = await getWorkOr404(artist.id, req.params.workId);
      if (!work) return res.status(404).json({ error: 'Work not found.' });

      let url = null;
      if (req.file) {
        url = `/uploads/works/${req.file.filename}`;
      } else if (req.body && req.body.url) {
        url = blankToNull(req.body.url);
      }
      if (!url) {
        return res.status(400).json({ error: 'Upload a file or provide a url.' });
      }

      const credit = blankToNull(req.body && req.body.credit);
      const source_url = blankToNull(req.body && req.body.source_url);
      const source_name = blankToNull(req.body && req.body.source_name);
      const maxSort =  await db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM work_photos WHERE work_id = ?')
        .get(work.id).m;
      const sort_order = maxSort + 1;
      const existingCount = await listPhotosForWork(db, work.id).length;
      const alt =
        blankToNull(req.body && req.body.alt) ||
        `${work.name || 'Work'}, photo ${existingCount + 1}`;

      const info =  await db
      .prepare(
          `INSERT INTO work_photos (work_id, url, credit, source_url, source_name, alt, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(work.id, url, credit, source_url, source_name, alt, sort_order);

      const photo = await db.prepare(`${photoSelect()} WHERE id = ?`).get(info.lastInsertRowid);
      return res.status(201).json({ item: photo, photos: await listPhotosForWork(db, work.id) });
      } catch (uploadErr) {
        return next(uploadErr);
      }
    });
  });

  router.put('/:id/works/:workId/photos/:photoId', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    const work = await getWorkOr404(artist.id, req.params.workId);
    if (!work) return res.status(404).json({ error: 'Work not found.' });

    const existing =  await db
      .prepare(`${photoSelect()} WHERE id = ? AND work_id = ?`)
      .get(Number(req.params.photoId), work.id);
    if (!existing) return res.status(404).json({ error: 'Photo not found.' });

    const credit = Object.prototype.hasOwnProperty.call(req.body || {}, 'credit')
      ? blankToNull(req.body.credit)
      : existing.credit;
    const source_url = Object.prototype.hasOwnProperty.call(req.body || {}, 'source_url')
      ? blankToNull(req.body.source_url)
      : existing.source_url;
    const source_name = Object.prototype.hasOwnProperty.call(req.body || {}, 'source_name')
      ? blankToNull(req.body.source_name)
      : existing.source_name;
    const alt = Object.prototype.hasOwnProperty.call(req.body || {}, 'alt')
      ? blankToNull(req.body.alt)
      : existing.alt;
    const url = Object.prototype.hasOwnProperty.call(req.body || {}, 'url')
      ? blankToNull(req.body.url) || existing.url
      : existing.url;

    await db.prepare(
      `UPDATE work_photos
       SET url = ?, credit = ?, source_url = ?, source_name = ?, alt = ?
       WHERE id = ?`
    ).run(url, credit, source_url, source_name, alt, existing.id);

    const photo = await db.prepare(`${photoSelect()} WHERE id = ?`).get(existing.id);
    return res.json({ item: photo, photos: await listPhotosForWork(db, work.id) });
  });

  router.post('/:id/works/:workId/photos/order', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    const work = await getWorkOr404(artist.id, req.params.workId);
    if (!work) return res.status(404).json({ error: 'Work not found.' });

    const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number) : null;
    if (!ids || !ids.length) {
      return res.status(400).json({ error: 'ids array is required.' });
    }

    const existing = await listPhotosForWork(db, work.id);
    const existingIds = new Set(existing.map((p) => p.id));
    if (ids.length !== existing.length || ids.some((id) => !existingIds.has(id))) {
      return res.status(400).json({ error: 'ids must list every photo for this work.' });
    }

    await db.transaction(async (tx) => {
      const update = tx.prepare(
        'UPDATE work_photos SET sort_order = ? WHERE id = ? AND work_id = ?'
      );
      for (let index = 0; index < ids.length; index += 1) {
        await update.run(index, ids[index], work.id);
      }
    });
    

    return res.json({ photos: await listPhotosForWork(db, work.id) });
  });

  router.delete('/:id/works/:workId/photos/:photoId', requireAdmin, async (req, res, next) => {
    const artist = await getArtistOr404(db, req.params.id);
    if (!artist) return res.status(404).json({ error: 'Not found.' });
    const work = await getWorkOr404(artist.id, req.params.workId);
    if (!work) return res.status(404).json({ error: 'Work not found.' });

    const result =  await db
      .prepare('DELETE FROM work_photos WHERE id = ? AND work_id = ?')
      .run(Number(req.params.photoId), work.id);
    if (result.changes === 0) return res.status(404).json({ error: 'Photo not found.' });
    res.json({ ok: true, photos: await listPhotosForWork(db, work.id) });
  });

  router.post('/:id/works/import', requireAdmin, async (req, res, next) => {
    csvUpload.single('file')(req, res, async (err) => {
      if (err) {
        return res.status(400).json({ error: err.message || 'Upload failed.' });
      }
      try {
        const artist = await getArtistOr404(db, req.params.id);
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
            error: `CSV must include columns: country, city (and optionally name, lat, lng, year, type, address, precision, status, about, source, note). Missing: ${missing.join(', ')}.`,
          });
        }

        const errors = [];
        let imported = 0;

        await db.transaction(async (tx) => {
          const insert = tx.prepare(
            `INSERT INTO works (
               artist_id, external_id, name, year, type, country, city, address,
               lat, lng, coords_precision, status, about, note, source_url, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
          );
          for (let index = 0; index < rows.length; index += 1) {
            const row = rows[index];
            const line = index + 2;
            const parsed = normalizeWorkCsvRow(row);
            if (
              !parsed.country &&
              !parsed.city &&
              parsed.latRaw === '' &&
              parsed.lngRaw === '' &&
              !parsed.name
            ) {
              continue;
            }
            const coordError = validateWorkCoords(
              parsed.lat,
              parsed.lng,
              parsed.latRaw,
              parsed.lngRaw
            );
            if (coordError) {
              errors.push(`Line ${line}: ${coordError}`);
              continue;
            }
            if (!parsed.country) {
              errors.push(`Line ${line}: country is required.`);
              continue;
            }
            if (!parsed.city) {
              errors.push(`Line ${line}: city is required.`);
              continue;
            }
            if (!parsed.status) {
              errors.push(`Line ${line}: status must be Visible, Check, Removed, or Temporary.`);
              continue;
            }
            await insert.run(
              artist.id,
              parsed.external_id,
              parsed.name,
              parsed.year,
              parsed.type,
              parsed.country,
              parsed.city,
              parsed.address,
              parsed.lat,
              parsed.lng,
              parsed.coords_precision,
              parsed.status,
              parsed.about,
              parsed.note,
              parsed.source_url
            );
            imported += 1;
          }

          if (errors.length) {
            const abort = new Error('CSV_VALIDATION');
            abort.errors = errors;
            throw abort;
          }
        });

        return res.status(201).json({
          imported,
          works: await listWorksForArtist(db, artist.id),
        });
      } catch (txErr) {
        if (txErr.message === 'CSV_VALIDATION') {
          return res.status(400).json({
            error: 'CSV validation failed; no rows imported.',
            details: txErr.errors.slice(0, 20),
          });
        }
        return next(txErr);
      }
    });
  });

  return router;
}

module.exports = { createArtistsRouter, ARTIST_STATUSES };
