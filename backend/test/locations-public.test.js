'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

const { createDb } = require('../src/db');
const { createLocationsRouter } = require('../src/routes/locations');
const { seedMapPins, SAMPLE_PINS } = require('../src/lib/seedMapPins');
const { migrateLocationsToPins } = require('../src/lib/migrateLocationsToPins');
const { createCorsMiddleware } = require('../src/middleware/cors');
const {
  PUBLIC_CACHE,
  validateLatLng,
  applyOverlapOffsets,
} = require('../src/lib/mapPinsPublic');

async function makeTempDb(fileName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-pins-'));
  process.env.SQLITE_PATH = path.join(tmpDir, fileName);
  process.env.SEED_ARTISTS = '0';
  process.env.SEED_BLOG = '0';
  process.env.SEED_LOCATIONS = '0';
  process.env.SEED_MAP_PINS = '0';
  process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
  process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
  process.env.BASE_URL = 'https://murallery-j0sv.onrender.com';
  const db = await createDb({
    seedArtists: false,
    seedBlog: false,
    seedMapPins: false,
    seedLocations: false,
  });
  return { tmpDir, db };
}

async function listen(app) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function insertArtistWork(db, { slug = 'banksy', name = 'Banksy', workName = 'Mural', externalId = 'W001' } = {}) {
  let artist = await db.prepare(`SELECT id FROM artists WHERE slug = ?`).get(slug);
  if (!artist) {
    const info = await db
      .prepare(
        `INSERT INTO artists (slug, name, status, short_bio) VALUES (?, ?, 'Active', '')`
      )
      .run(slug, name);
    artist = { id: info.lastInsertRowid };
  }
  const work = await db
    .prepare(
      `INSERT INTO works (artist_id, external_id, name, city, country, status)
       VALUES (?, ?, ?, 'Bristol', 'UK', 'Visible')`
    )
    .run(artist.id, externalId, workName);
  return { artistId: artist.id, workId: work.lastInsertRowid };
}

describe('map pins public API + validation', () => {
  it('validateLatLng enforces required finite ranges', () => {
    assert.equal(validateLatLng(40.7, -74).error, undefined);
    assert.match(validateLatLng(null, -74).error, /latitude/i);
    assert.match(validateLatLng(91, 0).error, /-90 and 90/);
    assert.match(validateLatLng(0, 181).error, /-180 and 180/);
  });

  it('applyOverlapOffsets keeps identical coords as separate display positions', () => {
    const items = [
      { id: 1, latitude: 51.5, longitude: -0.1, title: 'A' },
      { id: 2, latitude: 51.5, longitude: -0.1, title: 'B' },
    ];
    const out = applyOverlapOffsets(items);
    assert.equal(out.length, 2);
    assert.notEqual(out[0].display_latitude, out[1].display_latitude);
    assert.equal(out[0].latitude, 51.5);
    assert.equal(out[1].latitude, 51.5);
  });

  it('public API returns one item per published pin (never multi-artwork)', async () => {
    const { tmpDir, db } = await makeTempDb('filter.sqlite');
    const a = await insertArtistWork(db, { externalId: 'W001', workName: 'Live Work' });
    const b = await insertArtistWork(db, { externalId: 'W002', workName: 'Draft Work' });
    await db.prepare(
      `INSERT INTO work_photos (work_id, url, sort_order) VALUES (?, ?, 0)`
    ).run(a.workId, '/uploads/works/demo.jpg');

    await db.prepare(
      `INSERT INTO map_pins (work_id, place_name, address, latitude, longitude, status, updated_at)
       VALUES (?, 'Live place', 'Bristol', 51.45, -2.6, 'published', datetime('now'))`
    ).run(a.workId);
    await db.prepare(
      `INSERT INTO map_pins (work_id, place_name, latitude, longitude, status, updated_at)
       VALUES (?, 'Draft place', 40, -74, 'draft', datetime('now'))`
    ).run(b.workId);

    const app = express();
    app.use(createCorsMiddleware());
    app.use(express.json());
    app.use('/api/locations', createLocationsRouter(db));
    app.use('/api/map/pins', createLocationsRouter(db));
    const { baseUrl, close } = await listen(app);

    try {
      const list = await fetch(`${baseUrl}/api/locations/public`, {
        headers: { Origin: 'https://murallery.com', Accept: 'application/json' },
      });
      assert.equal(list.status, 200);
      assert.equal(list.headers.get('access-control-allow-origin'), 'https://murallery.com');
      assert.equal(list.headers.get('cache-control'), PUBLIC_CACHE);
      const body = await list.json();
      assert.equal(body.items.length, 1);
      assert.equal(body.items[0].title, 'Live Work');
      assert.equal(body.items[0].artist_name, 'Banksy');
      assert.equal(body.items[0].work_id, a.workId);
      assert.equal(Object.prototype.hasOwnProperty.call(body.items[0], 'artworks'), false);
      assert.ok(body.items[0].display_latitude != null);

      const alias = await fetch(`${baseUrl}/api/map/pins/public`);
      assert.equal(alias.status, 200);
      assert.equal((await alias.json()).items.length, 1);

      const draftId = (await db.prepare(`SELECT id FROM map_pins WHERE work_id = ?`).get(b.workId)).id;
      assert.equal((await fetch(`${baseUrl}/api/locations/public/${draftId}`)).status, 404);
    } finally {
      await close();
      await db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('admin create rejects invalid coords; two works at same spot stay two pins', async () => {
    const { tmpDir, db } = await makeTempDb('lifecycle.sqlite');
    const a = await insertArtistWork(db, { externalId: 'WA', workName: 'Pin A' });
    const b = await insertArtistWork(db, { externalId: 'WB', workName: 'Pin B' });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.isAuthenticated = () => true;
      req.user = { id: 1, email: 'admin@murallery.test', role: 'admin' };
      next();
    });
    app.use('/api/locations', createLocationsRouter(db));
    const { baseUrl, close } = await listen(app);

    try {
      const bad = await fetch(`${baseUrl}/api/locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          work_id: a.workId,
          latitude: 120,
          longitude: 10,
          status: 'published',
        }),
      });
      assert.equal(bad.status, 400);

      const first = await fetch(`${baseUrl}/api/locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          work_id: a.workId,
          place_name: 'Same spot',
          latitude: 51.5,
          longitude: -0.12,
          status: 'published',
        }),
      });
      assert.equal(first.status, 201);
      const pinA = (await first.json()).item;

      const second = await fetch(`${baseUrl}/api/locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          work_id: b.workId,
          place_name: 'Same spot',
          latitude: 51.5,
          longitude: -0.12,
          status: 'published',
        }),
      });
      assert.equal(second.status, 201);

      const pub = await fetch(`${baseUrl}/api/locations/public`);
      const items = (await pub.json()).items;
      assert.equal(items.length, 2);
      assert.notEqual(items[0].display_latitude, items[1].display_latitude);

      const unpublished = await fetch(`${baseUrl}/api/locations/${pinA.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ status: 'draft' }),
      });
      assert.equal(unpublished.status, 200);
      assert.equal((await (await fetch(`${baseUrl}/api/locations/public`)).json()).items.length, 1);
    } finally {
      await close();
      await db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('migrates legacy multi-work locations into one pin per work and is idempotent', async () => {
    const { tmpDir, db } = await makeTempDb('migrate.sqlite');
    const a = await insertArtistWork(db, { externalId: 'M1', workName: 'One' });
    const b = await insertArtistWork(db, { externalId: 'M2', workName: 'Two' });

    const loc = await db
      .prepare(
        `INSERT INTO locations (slug, name, description, address, latitude, longitude, status)
         VALUES ('legacy-multi', 'Legacy Multi', '', 'Somewhere', 10, 20, 'published')`
      )
      .run();
    await db.prepare(
      `INSERT INTO location_works (location_id, work_id, note, sort_order) VALUES (?, ?, 'n1', 0)`
    ).run(loc.lastInsertRowid, a.workId);
    await db.prepare(
      `INSERT INTO location_works (location_id, work_id, note, sort_order) VALUES (?, ?, NULL, 1)`
    ).run(loc.lastInsertRowid, b.workId);

    const empty = await db
      .prepare(
        `INSERT INTO locations (slug, name, description, latitude, longitude, status)
         VALUES ('legacy-empty', 'Empty', '', 1, 2, 'draft')`
      )
      .run();

    const first = await migrateLocationsToPins(db);
    assert.equal(first.converted, 2);
    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM map_pins`).get()).n, 2);
    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM locations WHERE id = ?`).get(empty.lastInsertRowid)).n, 0);
    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM locations WHERE slug = 'legacy-multi'`).get()).n, 0);

    const pins = await db.prepare(`SELECT work_id, latitude, longitude, status, place_name FROM map_pins ORDER BY work_id`).all();
    assert.equal(pins.length, 2);
    assert.ok(pins.every((p) => p.latitude === 10 && p.longitude === 20 && p.status === 'published'));

    const second = await migrateLocationsToPins(db);
    assert.equal(second.converted, 0);
    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM map_pins`).get()).n, 2);

    await db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seed inserts sample pins once and never re-publishes unpublished work pins', async () => {
    const prevSeed = process.env.SEED_MAP_PINS;
    const prevLoc = process.env.SEED_LOCATIONS;
    delete process.env.SEED_MAP_PINS;
    delete process.env.SEED_LOCATIONS;
    const { tmpDir, db } = await makeTempDb('seed.sqlite');
    delete process.env.SEED_MAP_PINS;
    delete process.env.SEED_LOCATIONS;

    // Seed needs works with matching external_ids; create the sample works.
    for (const sample of SAMPLE_PINS) {
      await insertArtistWork(db, {
        slug: `artist-${sample.workExternalId.toLowerCase()}`,
        name: `Artist ${sample.workExternalId}`,
        externalId: sample.workExternalId,
        workName: `Work ${sample.workExternalId}`,
      });
    }

    const first = await seedMapPins(db);
    assert.equal(first.inserted, SAMPLE_PINS.length);

    const published = await db
      .prepare(
        `SELECT w.external_id AS ext, p.status
         FROM map_pins p JOIN works w ON w.id = p.work_id
         WHERE w.external_id = 'W001'`
      )
      .get();
    assert.equal(published.status, 'published');

    await db.prepare(
      `UPDATE map_pins SET status = 'draft', updated_at = datetime('now')
       WHERE work_id = (SELECT id FROM works WHERE external_id = 'W001')`
    ).run();

    const second = await seedMapPins(db);
    assert.equal(second.inserted, 0);
    const again = await db
      .prepare(
        `SELECT p.status FROM map_pins p
         JOIN works w ON w.id = p.work_id WHERE w.external_id = 'W001'`
      )
      .get();
    assert.equal(again.status, 'draft');

    await db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevSeed === undefined) delete process.env.SEED_MAP_PINS;
    else process.env.SEED_MAP_PINS = prevSeed;
    if (prevLoc === undefined) delete process.env.SEED_LOCATIONS;
    else process.env.SEED_LOCATIONS = prevLoc;
  });
});
