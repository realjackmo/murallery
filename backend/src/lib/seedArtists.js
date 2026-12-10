'use strict';

const fs = require('fs');
const path = require('path');
const { parseCsv } = require('./csv');
const { slugify, SLUG_RE } = require('./slugify');

const ARTIST_STATUSES = new Set(['Active', 'Deceased', 'Retired']);
const WORK_STATUSES = new Set(['Visible', 'Check', 'Removed', 'Temporary']);
const DEFAULT_ARTISTS_CSV = path.resolve(__dirname, '..', '..', 'data', 'artists.csv');
const DEFAULT_WORKS_CSV = path.resolve(__dirname, '..', '..', 'data', 'works.csv');
const DEFAULT_PHOTOS_CSV = path.resolve(__dirname, '..', '..', 'data', 'work_photos.csv');

function blankToNull(value) {
  if (value == null) return null;
  const s = String(value).trim();
  if (s === '' || s === '—' || s === '-' || s === '–') return null;
  return s;
}

function pick(row, ...keys) {
  for (const key of keys) {
    const lower = String(key).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(row, lower) && row[lower] != null) {
      return row[lower];
    }
    if (Object.prototype.hasOwnProperty.call(row, key) && row[key] != null) {
      return row[key];
    }
  }
  return '';
}

function buildNotes(row) {
  const parts = [];
  const readMore = blankToNull(pick(row, 'read more', 'read_more'));
  const collection = blankToNull(pick(row, 'collection'));
  const handleCheck = blankToNull(pick(row, 'handle check', 'handle_check'));
  if (readMore) parts.push(`Read more: ${readMore}`);
  if (collection) parts.push(`Collection: ${collection}`);
  if (handleCheck) parts.push(`Handle check: ${handleCheck}`);
  return parts.length ? parts.join('\n') : null;
}

async function uniqueSlug(db, baseSlug, used) {
  let slug = baseSlug;
  let n = 2;
  while (
    used.has(slug) ||
    (await db.prepare('SELECT 1 AS ok FROM artists WHERE slug = ?').get(slug))
  ) {
    slug = `${baseSlug}-${n}`.slice(0, 120);
    n += 1;
  }
  used.add(slug);
  return slug;
}

function mapArtistRow(row) {
  const name = blankToNull(pick(row, 'artist', 'name'));
  if (!name) return null;

  const statusRaw = blankToNull(pick(row, 'status')) || 'Active';
  const status = ARTIST_STATUSES.has(statusRaw) ? statusRaw : null;
  if (!status) {
    return { error: `Invalid status "${statusRaw}" for ${name}` };
  }

  const externalId = blankToNull(pick(row, 'artist id', 'artist_id', 'external_id'));
  const slugFromCsv = blankToNull(pick(row, 'slug'));
  const baseSlug = slugFromCsv || slugify(name);
  if (!baseSlug || !SLUG_RE.test(baseSlug)) {
    return { error: `Could not derive slug for ${name}` };
  }

  // Short bio only — never append "Read more: URL" (old bug).
  const shortBio = blankToNull(pick(row, 'short bio', 'short_bio')) || '';

  return {
    external_id: externalId,
    name,
    baseSlug,
    picture_url: blankToNull(pick(row, 'picture', 'picture_url')),
    picture_credit: blankToNull(pick(row, 'picture credit', 'picture_credit')),
    picture_source_url: blankToNull(pick(row, 'picture source', 'picture_source', 'picture_source_url')),
    origin: blankToNull(pick(row, 'origin')),
    based_in: blankToNull(pick(row, 'based in', 'based_in')),
    origin_country: blankToNull(pick(row, 'origin country', 'origin_country')),
    based_countries: blankToNull(pick(row, 'based in country', 'based_countries', 'based in countries')),
    status,
    short_bio: shortBio,
    instagram: blankToNull(pick(row, 'instagram')),
    website: blankToNull(pick(row, 'website')),
    notes: buildNotes(row),
  };
}

function parseCoord(raw) {
  const s = blankToNull(raw);
  if (s == null) return { value: null, raw: '' };
  const n = Number(s);
  return { value: Number.isFinite(n) ? n : NaN, raw: s };
}

function mapWorkRow(row) {
  const workRef = blankToNull(pick(row, 'work_ref', 'external_id'));
  const artistExternalId = blankToNull(pick(row, 'artist_id', 'artist id'));
  if (!workRef || !artistExternalId) return null;

  const country = blankToNull(pick(row, 'country'));
  const city = blankToNull(pick(row, 'city'));
  if (!country || !city) {
    return { error: `Work ${workRef} is missing country/city` };
  }

  const statusRaw = blankToNull(pick(row, 'status')) || 'Check';
  if (!WORK_STATUSES.has(statusRaw)) {
    return { error: `Work ${workRef} has invalid status "${statusRaw}"` };
  }

  const latParsed = parseCoord(pick(row, 'lat'));
  const lngParsed = parseCoord(pick(row, 'lng'));
  if (latParsed.raw === '' && lngParsed.raw === '') {
    // both empty OK
  } else if (latParsed.raw === '' || lngParsed.raw === '') {
    return { error: `Work ${workRef}: lat and lng must both be set or both empty` };
  } else if (!Number.isFinite(latParsed.value) || !Number.isFinite(lngParsed.value)) {
    return { error: `Work ${workRef}: lat/lng must be numbers` };
  }

  return {
    external_id: workRef,
    artist_external_id: artistExternalId,
    name: blankToNull(pick(row, 'name')),
    year: blankToNull(pick(row, 'year')),
    type: blankToNull(pick(row, 'type')),
    country,
    city,
    address: blankToNull(pick(row, 'address')),
    lat: latParsed.raw === '' ? null : latParsed.value,
    lng: lngParsed.raw === '' ? null : lngParsed.value,
    coords_precision: blankToNull(pick(row, 'precision', 'coords_precision')),
    status: statusRaw,
    about: blankToNull(pick(row, 'about')),
    note: blankToNull(pick(row, 'note')),
    source_url: blankToNull(pick(row, 'source', 'source_url')),
  };
}

function mapPhotoRow(row) {
  const workRef = blankToNull(pick(row, 'work_ref'));
  const picture = blankToNull(pick(row, 'picture', 'url'));
  if (!workRef || !picture) return null;
  const sortRaw = blankToNull(pick(row, 'sort', 'sort_order')) || '0';
  const sortOrder = Number(sortRaw);
  return {
    work_ref: workRef,
    sort_order: Number.isFinite(sortOrder) ? sortOrder : 0,
    url: picture,
    credit: blankToNull(pick(row, 'credit')),
    source_url: blankToNull(pick(row, 'source', 'source_url')),
    source_name: blankToNull(pick(row, 'source_name')),
    title: blankToNull(pick(row, 'title')),
  };
}

function resolveArtistsCsvPath(csvPath) {
  if (csvPath) return path.resolve(csvPath);
  if (process.env.ARTISTS_SEED_CSV) {
    return path.resolve(process.env.ARTISTS_SEED_CSV);
  }
  return DEFAULT_ARTISTS_CSV;
}

async function seedWorksAndPhotos(db, options = {}) {
  const worksDisabled = String(process.env.SEED_WORKS || '').trim() === '0';
  if (worksDisabled && !options.force) {
    return { works: 0, photos: 0, reason: 'works-disabled' };
  }

  const worksPath = options.worksCsvPath
    ? path.resolve(options.worksCsvPath)
    : DEFAULT_WORKS_CSV;
  const photosPath = options.photosCsvPath
    ? path.resolve(options.photosCsvPath)
    : DEFAULT_PHOTOS_CSV;

  let worksInserted = 0;
  let photosInserted = 0;

  if (fs.existsSync(worksPath)) {
    const { rows } = parseCsv(fs.readFileSync(worksPath, 'utf8'));
    const mapped = [];
    const errors = [];
    for (const row of rows) {
      const item = mapWorkRow(row);
      if (!item) continue;
      if (item.error) {
        errors.push(item.error);
        continue;
      }
      mapped.push(item);
    }
    if (errors.length) {
      throw new Error(`Works seed aborted: ${errors.join('; ')}`);
    }

    const artistRows = await db
      .prepare('SELECT id, external_id FROM artists WHERE external_id IS NOT NULL')
      .all();
    const artistByExternal = new Map(artistRows.map((r) => [r.external_id, r.id]));

    const insertWork = db.prepare(`
      INSERT INTO works (
        artist_id, external_id, name, year, type, country, city, address,
        lat, lng, coords_precision, status, about, note, source_url, updated_at
      ) VALUES (
        @artist_id, @external_id, @name, @year, @type, @country, @city, @address,
        @lat, @lng, @coords_precision, @status, @about, @note, @source_url, datetime('now')
      )
    `);

    for (const work of mapped) {
      const artistId = artistByExternal.get(work.artist_external_id);
      if (!artistId) {
        throw new Error(`Works seed: unknown artist_id ${work.artist_external_id} for ${work.external_id}`);
      }
      await insertWork.run({
        artist_id: artistId,
        external_id: work.external_id,
        name: work.name,
        year: work.year,
        type: work.type,
        country: work.country,
        city: work.city,
        address: work.address,
        lat: work.lat,
        lng: work.lng,
        coords_precision: work.coords_precision,
        status: work.status,
        about: work.about,
        note: work.note,
        source_url: work.source_url,
      });
      worksInserted += 1;
    }
    console.log(`[db] Seeded ${worksInserted} works from ${worksPath}`);
  } else {
    console.warn(`[db] Works seed CSV missing at ${worksPath}`);
  }

  if (fs.existsSync(photosPath) && worksInserted > 0) {
    const { rows } = parseCsv(fs.readFileSync(photosPath, 'utf8'));
    const workRows = await db
      .prepare('SELECT id, external_id, name FROM works WHERE external_id IS NOT NULL')
      .all();
    const workByExternal = new Map(workRows.map((r) => [r.external_id, r]));
    const insertPhoto = db.prepare(`
      INSERT INTO work_photos (work_id, url, credit, source_url, source_name, alt, sort_order)
      VALUES (@work_id, @url, @credit, @source_url, @source_name, @alt, @sort_order)
    `);

    const counts = new Map();
    for (const row of rows) {
      const item = mapPhotoRow(row);
      if (!item) continue;
      const work = workByExternal.get(item.work_ref);
      if (!work) {
        throw new Error(`Photos seed: unknown work_ref ${item.work_ref}`);
      }
      const n = (counts.get(item.work_ref) || 0) + 1;
      counts.set(item.work_ref, n);
      const workName = work.name || item.work_ref;
      await insertPhoto.run({
        work_id: work.id,
        url: item.url,
        credit: item.credit,
        source_url: item.source_url,
        source_name: item.source_name,
        alt: `${workName}, photo ${n}`,
        sort_order: item.sort_order,
      });
      photosInserted += 1;
    }
    console.log(`[db] Seeded ${photosInserted} work photos from ${photosPath}`);
  }

  return { works: worksInserted, photos: photosInserted };
}

/**
 * Seed artists (+ works + photos) from bundled CSVs when the artists table is empty.
 * Idempotent: no-ops if any artists already exist (unless force=true).
 * Set SEED_ARTISTS=0 to disable auto-seed on boot.
 * Set SEED_WORKS=0 to skip works/photos (artists still seed).
 */
async function seedArtistsFromCsv(db, options = {}) {
  const force = Boolean(options.force);
  const disabled = String(process.env.SEED_ARTISTS || '').trim() === '0';
  if (disabled && !force) {
    return { seeded: false, reason: 'disabled', inserted: 0 };
  }

  const countRow = await db.prepare('SELECT COUNT(*) AS n FROM artists').get();
  const count = Number(countRow && countRow.n) || 0;
  if (count > 0 && !force) {
    return { seeded: false, reason: 'not-empty', inserted: 0, existing: count };
  }

  const csvPath = resolveArtistsCsvPath(options.csvPath);
  if (!fs.existsSync(csvPath)) {
    console.warn(`[db] Artists seed CSV missing at ${csvPath}`);
    return { seeded: false, reason: 'missing-csv', inserted: 0, csvPath };
  }

  const text = fs.readFileSync(csvPath, 'utf8');
  const { rows } = parseCsv(text);
  if (!rows.length) {
    console.warn(`[db] Artists seed CSV is empty: ${csvPath}`);
    return { seeded: false, reason: 'empty-csv', inserted: 0, csvPath };
  }

  const mapped = [];
  const errors = [];
  for (const row of rows) {
    const item = mapArtistRow(row);
    if (!item) continue;
    if (item.error) {
      errors.push(item.error);
      continue;
    }
    mapped.push(item);
  }

  if (errors.length) {
    throw new Error(`Artists seed aborted: ${errors.join('; ')}`);
  }
  if (!mapped.length) {
    return { seeded: false, reason: 'no-valid-rows', inserted: 0, csvPath };
  }

  const usedSlugs = new Set();
  let worksResult = { works: 0, photos: 0 };

  let inserted = 0;
  await db.transaction(async (tx) => {
    if (force && count > 0) {
      await tx.exec('DELETE FROM work_photos; DELETE FROM works; DELETE FROM artists;');
    }
    const txInsert = tx.prepare(`
    INSERT INTO artists (
      slug, name, picture_url, picture_credit, picture_source_url,
      origin, based_in, origin_country, based_countries, status,
      short_bio, instagram, website, external_id, notes
    ) VALUES (
      @slug, @name, @picture_url, @picture_credit, @picture_source_url,
      @origin, @based_in, @origin_country, @based_countries, @status,
      @short_bio, @instagram, @website, @external_id, @notes
    )
  `);
    for (const artist of mapped) {
      const slug = await uniqueSlug(tx, artist.baseSlug, usedSlugs);
      await txInsert.run({
        slug,
        name: artist.name,
        picture_url: artist.picture_url,
        picture_credit: artist.picture_credit,
        picture_source_url: artist.picture_source_url,
        origin: artist.origin,
        based_in: artist.based_in,
        origin_country: artist.origin_country,
        based_countries: artist.based_countries,
        status: artist.status,
        short_bio: artist.short_bio || '',
        instagram: artist.instagram,
        website: artist.website,
        external_id: artist.external_id,
        notes: artist.notes,
      });
      inserted += 1;
    }
    worksResult = await seedWorksAndPhotos(tx, options);
  });
  console.log(`[db] Seeded ${inserted} artists from ${csvPath}`);
  return {
    seeded: true,
    inserted,
    csvPath,
    skipped: rows.length - mapped.length,
    works: worksResult.works,
    photos: worksResult.photos,
  };
}

module.exports = {
  seedArtistsFromCsv,
  mapArtistRow,
  mapWorkRow,
  mapPhotoRow,
  buildNotes,
  DEFAULT_ARTISTS_CSV: DEFAULT_ARTISTS_CSV,
  DEFAULT_CSV: DEFAULT_ARTISTS_CSV,
  ARTIST_STATUSES,
  WORK_STATUSES,
};
