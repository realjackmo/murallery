'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

const { createDb } = require('../src/db');
const { createLocationsRouter } = require('../src/routes/locations');
const { seedLocations, SAMPLE_LOCATIONS } = require('../src/lib/seedLocations');
const { createCorsMiddleware } = require('../src/middleware/cors');
const { PUBLIC_CACHE, validateLatLng } = require('../src/lib/locationsPublic');

function makeTempDb(fileName, options = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-locations-'));
  process.env.SQLITE_PATH = path.join(tmpDir, fileName);
  process.env.SEED_ARTISTS = '0';
  process.env.SEED_BLOG = '0';
  process.env.SEED_LOCATIONS = options.seedLocations === true ? '1' : '0';
  process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
  process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
  process.env.BASE_URL = 'https://murallery-j0sv.onrender.com';
  const db = createDb({
    seedArtists: false,
    seedBlog: false,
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

function insertLocation(db, values) {
  const info = db
    .prepare(
      `INSERT INTO locations
        (slug, name, description, address, latitude, longitude, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .run(
      values.slug,
      values.name,
      values.description || '',
      values.address || null,
      values.latitude,
      values.longitude,
      values.status
    );
  return info.lastInsertRowid;
}

describe('locations public API + validation', () => {
  it('validateLatLng enforces required finite ranges', () => {
    assert.equal(validateLatLng(40.7, -74).error, undefined);
    assert.match(validateLatLng(null, -74).error, /latitude/i);
    assert.match(validateLatLng(40.7, null).error, /longitude/i);
    assert.match(validateLatLng('x', -74).error, /number/i);
    assert.match(validateLatLng(91, 0).error, /-90 and 90/);
    assert.match(validateLatLng(0, 181).error, /-180 and 180/);
    assert.match(validateLatLng(-91, 0).error, /-90 and 90/);
    assert.match(validateLatLng(0, -181).error, /-180 and 180/);
  });

  it('public API returns only published locations with sanitized artworks', async () => {
    const { tmpDir, db } = makeTempDb('filter.sqlite');

    const artist = db
      .prepare(
        `INSERT INTO artists (slug, name, status, short_bio)
         VALUES ('banksy', 'Banksy', 'Active', '')`
      )
      .run();
    const work = db
      .prepare(
        `INSERT INTO works (artist_id, external_id, name, city, country, status)
         VALUES (?, 'W001', 'Well Hung Lover', 'Bristol', 'UK', 'Visible')`
      )
      .run(artist.lastInsertRowid);
    db.prepare(
      `INSERT INTO work_photos (work_id, url, sort_order) VALUES (?, ?, 0)`
    ).run(work.lastInsertRowid, '/uploads/works/demo.jpg');

    const liveId = insertLocation(db, {
      slug: 'live-pin',
      name: 'Live Pin',
      description: 'Published demo',
      address: 'Bristol',
      latitude: 51.45,
      longitude: -2.6,
      status: 'published',
    });
    insertLocation(db, {
      slug: 'draft-pin',
      name: 'Draft Pin',
      description: 'Hidden',
      latitude: 40,
      longitude: -74,
      status: 'draft',
    });
    db.prepare(
      `INSERT INTO location_works (location_id, work_id, note, sort_order)
       VALUES (?, ?, 'Near Park Street', 0)`
    ).run(liveId, work.lastInsertRowid);

    const app = express();
    app.use(createCorsMiddleware());
    app.use(express.json());
    app.use('/api/locations', createLocationsRouter(db));
    const { baseUrl, close } = await listen(app);

    try {
      const list = await fetch(`${baseUrl}/api/locations/public`, {
        headers: { Origin: 'https://murallery.com', Accept: 'application/json' },
      });
      assert.equal(list.status, 200);
      assert.equal(list.headers.get('access-control-allow-origin'), 'https://murallery.com');
      assert.equal(list.headers.get('cache-control'), PUBLIC_CACHE);
      const body = await list.json();
      assert.deepEqual(
        body.items.map((item) => item.slug),
        ['live-pin']
      );
      assert.equal(body.items[0].name, 'Live Pin');
      assert.equal(body.items[0].artworks.length, 1);
      assert.equal(body.items[0].artworks[0].title, 'Well Hung Lover');
      assert.equal(body.items[0].artworks[0].artist_name, 'Banksy');
      assert.equal(
        body.items[0].artworks[0].image,
        'https://murallery-j0sv.onrender.com/uploads/works/demo.jpg'
      );
      assert.match(body.items[0].artworks[0].href, /\/artists\/banksy#card-W001/);
      assert.equal(body.items[0].artworks[0].note, 'Near Park Street');
      assert.equal(Object.prototype.hasOwnProperty.call(body.items[0], 'status'), false);

      const draft = await fetch(`${baseUrl}/api/locations/public/draft-pin`);
      assert.equal(draft.status, 404);

      const live = await fetch(`${baseUrl}/api/locations/public/live-pin`);
      assert.equal(live.status, 200);
      assert.equal(live.headers.get('cache-control'), PUBLIC_CACHE);
      assert.equal((await live.json()).item.slug, 'live-pin');
    } finally {
      await close();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('admin create rejects invalid coordinates; publish lifecycle hides drafts', async () => {
    const { tmpDir, db } = makeTempDb('lifecycle.sqlite');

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
      const badLat = await fetch(`${baseUrl}/api/locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: 'Bad',
          slug: 'bad-lat',
          latitude: 120,
          longitude: 10,
          status: 'published',
        }),
      });
      assert.equal(badLat.status, 400);
      assert.match((await badLat.json()).error, /latitude/i);

      const badLng = await fetch(`${baseUrl}/api/locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: 'Bad',
          slug: 'bad-lng',
          latitude: 10,
          longitude: 200,
          status: 'draft',
        }),
      });
      assert.equal(badLng.status, 400);
      assert.match((await badLng.json()).error, /longitude/i);

      const created = await fetch(`${baseUrl}/api/locations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: 'Lifecycle Pin',
          slug: 'lifecycle-pin',
          description: 'Toggle me',
          latitude: 51.5,
          longitude: -0.12,
          status: 'published',
        }),
      });
      assert.equal(created.status, 201);
      const item = (await created.json()).item;
      assert.equal(item.status, 'published');

      let publicList = await fetch(`${baseUrl}/api/locations/public`);
      assert.deepEqual((await publicList.json()).items.map((i) => i.slug), ['lifecycle-pin']);

      const unpublished = await fetch(`${baseUrl}/api/locations/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ status: 'draft' }),
      });
      assert.equal(unpublished.status, 200);
      assert.equal((await unpublished.json()).item.status, 'draft');

      publicList = await fetch(`${baseUrl}/api/locations/public`);
      assert.deepEqual((await publicList.json()).items, []);
      assert.equal((await fetch(`${baseUrl}/api/locations/public/lifecycle-pin`)).status, 404);
    } finally {
      await close();
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('seed inserts samples once and never re-publishes unpublished slugs', () => {
    const prevSeed = process.env.SEED_LOCATIONS;
    delete process.env.SEED_LOCATIONS;
    const { tmpDir, db } = makeTempDb('seed.sqlite');
    delete process.env.SEED_LOCATIONS;

    const first = seedLocations(db);
    assert.equal(first.inserted, SAMPLE_LOCATIONS.length);
    const rows = db
      .prepare(`SELECT slug, status FROM locations ORDER BY slug`)
      .all();
    assert.ok(rows.some((r) => r.slug === 'sample-bristol-park-street' && r.status === 'published'));
    assert.ok(rows.some((r) => r.slug === 'sample-sao-paulo-draft' && r.status === 'draft'));

    db.prepare(
      `UPDATE locations SET status = 'draft', updated_at = datetime('now')
       WHERE slug = 'sample-bristol-park-street'`
    ).run();

    const second = seedLocations(db);
    assert.equal(second.inserted, 0);
    assert.equal(second.skipped, SAMPLE_LOCATIONS.length);

    const bristol = db
      .prepare(`SELECT status FROM locations WHERE slug = ?`)
      .get('sample-bristol-park-street');
    assert.equal(bristol.status, 'draft');

    const publicCount = db
      .prepare(`SELECT COUNT(*) AS n FROM locations WHERE status = 'published'`)
      .get().n;
    assert.equal(publicCount, 1); // london sample still published

    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevSeed === undefined) delete process.env.SEED_LOCATIONS;
    else process.env.SEED_LOCATIONS = prevSeed;
  });
});
