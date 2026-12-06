'use strict';

const fs = require('fs');
const path = require('path');
const { parseCsv } = require('./csv');
const { slugify, SLUG_RE } = require('./slugify');

const ARTIST_STATUSES = new Set(['Active', 'Deceased', 'Retired']);
const DEFAULT_CSV = path.resolve(__dirname, '..', '..', 'data', 'artists.csv');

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

function buildShortBio(row) {
  // Public Short Bio = Known for only. Notes stay in admin `notes`;
  // Read more is its own linked field (not dumped into the bio).
  return blankToNull(pick(row, 'known for', 'known_for', 'short_bio')) || '';
}

function buildWebsiteAndReadMore(row) {
  const website = blankToNull(pick(row, 'website'));
  const readMore = blankToNull(pick(row, 'read more', 'read_more'));
  if (website && readMore && website !== readMore) {
    return { website, read_more: readMore };
  }
  if (website) {
    return { website, read_more: null };
  }
  // No dedicated website → promote Read more into Website for public link field.
  if (readMore) {
    return { website: readMore, read_more: null };
  }
  return { website: null, read_more: null };
}

/**
 * One-time repair for artists seeded before Read more was split out of short_bio.
 * Strips trailing "Read more: <url>" from bio and fills website / read_more.
 */
function repairArtistReadMoreLinks(db) {
  const rows = db
    .prepare(
      `SELECT id, short_bio, website, read_more
       FROM artists
       WHERE short_bio LIKE '%Read more:%'`
    )
    .all();
  if (!rows.length) return { repaired: 0 };

  const update = db.prepare(
    `UPDATE artists
     SET short_bio = ?, website = ?, read_more = ?, updated_at = datetime('now')
     WHERE id = ?`
  );

  let repaired = 0;
  const run = db.transaction((items) => {
    for (const row of items) {
      const bio = String(row.short_bio || '');
      const match = bio.match(/\n\nRead more:\s*(\S+)\s*$/i) || bio.match(/^Read more:\s*(\S+)\s*$/i);
      if (!match) continue;
      const url = match[1];
      const cleaned = bio.slice(0, match.index).trimEnd();
      let website = row.website || null;
      let readMore = row.read_more || null;
      if (!website) {
        website = url;
      } else if (website !== url && !readMore) {
        readMore = url;
      }
      update.run(cleaned, website, readMore, row.id);
      repaired += 1;
    }
  });
  run(rows);
  if (repaired) {
    console.log(`[db] Repaired Read more links on ${repaired} artist bio(s)`);
  }
  return { repaired };
}

function buildNotes(row) {
  const parts = [];
  const artistId = blankToNull(pick(row, 'artist id', 'artist_id', 'external_id'));
  const collection = blankToNull(pick(row, 'collection'));
  const handleCheck = blankToNull(pick(row, 'handle check', 'handle_check'));
  if (artistId) parts.push(`Artist ID: ${artistId}`);
  if (collection) parts.push(`Collection: ${collection}`);
  if (handleCheck) parts.push(`Handle check: ${handleCheck}`);
  return parts.length ? parts.join('\n') : null;
}

function uniqueSlug(db, baseSlug, used) {
  let slug = baseSlug;
  let n = 2;
  while (
    used.has(slug) ||
    db.prepare('SELECT 1 AS ok FROM artists WHERE slug = ?').get(slug)
  ) {
    slug = `${baseSlug}-${n}`.slice(0, 120);
    n += 1;
  }
  used.add(slug);
  return slug;
}

function mapSheetRow(row) {
  const name = blankToNull(pick(row, 'artist', 'name'));
  if (!name) return null;

  const statusRaw = blankToNull(pick(row, 'status')) || 'Active';
  const status = ARTIST_STATUSES.has(statusRaw) ? statusRaw : null;
  if (!status) {
    return { error: `Invalid status "${statusRaw}" for ${name}` };
  }

  const externalId = blankToNull(pick(row, 'artist id', 'artist_id', 'external_id'));
  const baseSlug = slugify(name);
  if (!baseSlug || !SLUG_RE.test(baseSlug)) {
    return { error: `Could not derive slug for ${name}` };
  }

  const links = buildWebsiteAndReadMore(row);

  return {
    external_id: externalId,
    name,
    baseSlug,
    picture_url: null,
    origin: blankToNull(pick(row, 'origin')),
    based_in: blankToNull(pick(row, 'based in', 'based_in')),
    status,
    short_bio: buildShortBio(row),
    instagram: blankToNull(pick(row, 'instagram')),
    website: links.website,
    read_more: links.read_more,
    notes: buildNotes(row),
  };
}

function resolveCsvPath(csvPath) {
  if (csvPath) return path.resolve(csvPath);
  if (process.env.ARTISTS_SEED_CSV) {
    return path.resolve(process.env.ARTISTS_SEED_CSV);
  }
  return DEFAULT_CSV;
}

/**
 * Seed artists from the bundled sheet CSV when the artists table is empty.
 * Idempotent: no-ops if any artists already exist (unless force=true).
 * Set SEED_ARTISTS=0 to disable auto-seed on boot.
 */
function seedArtistsFromCsv(db, options = {}) {
  const force = Boolean(options.force);
  const disabled = String(process.env.SEED_ARTISTS || '').trim() === '0';
  if (disabled && !force) {
    return { seeded: false, reason: 'disabled', inserted: 0 };
  }

  const count = db.prepare('SELECT COUNT(*) AS n FROM artists').get().n;
  if (count > 0 && !force) {
    return { seeded: false, reason: 'not-empty', inserted: 0, existing: count };
  }

  const csvPath = resolveCsvPath(options.csvPath);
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
    const item = mapSheetRow(row);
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

  const insert = db.prepare(`
    INSERT INTO artists (
      slug, name, picture_url, origin, based_in, status,
      short_bio, instagram, website, read_more, external_id, notes
    ) VALUES (
      @slug, @name, @picture_url, @origin, @based_in, @status,
      @short_bio, @instagram, @website, @read_more, @external_id, @notes
    )
  `);

  const usedSlugs = new Set();
  const insertAll = db.transaction((artists) => {
    if (force && count > 0) {
      db.exec('DELETE FROM works; DELETE FROM artists;');
    }
    let n = 0;
    for (const artist of artists) {
      const slug = uniqueSlug(db, artist.baseSlug, usedSlugs);
      insert.run({
        slug,
        name: artist.name,
        picture_url: artist.picture_url,
        origin: artist.origin,
        based_in: artist.based_in,
        status: artist.status,
        short_bio: artist.short_bio || '',
        instagram: artist.instagram,
        website: artist.website,
        read_more: artist.read_more,
        external_id: artist.external_id,
        notes: artist.notes,
      });
      n += 1;
    }
    return n;
  });

  const inserted = insertAll(mapped);
  console.log(`[db] Seeded ${inserted} artists from ${csvPath}`);
  return { seeded: true, inserted, csvPath, skipped: rows.length - mapped.length };
}

module.exports = {
  seedArtistsFromCsv,
  mapSheetRow,
  buildShortBio,
  buildWebsiteAndReadMore,
  repairArtistReadMoreLinks,
  DEFAULT_CSV,
};
