'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

const { createDb } = require('../src/db');
const { createBlogRouter } = require('../src/routes/blog');
const { seedBlogFromStatic } = require('../src/lib/seedBlog');

function makeTempDb(fileName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-blog-'));
  process.env.SQLITE_PATH = path.join(tmpDir, fileName);
  process.env.SEED_ARTISTS = '0';
  process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
  process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
  return { tmpDir, db: createDb({ seedArtists: false }) };
}

describe('public blog published filter + draft seed', () => {
  it('public API omits unpublished posts', async () => {
    const prevSeedBlog = process.env.SEED_BLOG;
    process.env.SEED_BLOG = '0';
    const { tmpDir, db } = makeTempDb('filter.sqlite');

    db.prepare(
      `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, datetime('now'))`
    ).run('live-post', 'Live', 'body', 1, new Date().toISOString());
    db.prepare(
      `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, datetime('now'))`
    ).run('draft-post', 'Draft', 'body', 0, null);

    const app = express();
    app.use('/api/blog', createBlogRouter(db));
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    try {
      const list = await fetch(`http://127.0.0.1:${port}/api/blog/public`);
      assert.equal(list.status, 200);
      const body = await list.json();
      assert.deepEqual(
        body.items.map((item) => item.slug),
        ['live-post']
      );

      const draft = await fetch(`http://127.0.0.1:${port}/api/blog/public/draft-post`);
      assert.equal(draft.status, 404);

      const live = await fetch(`http://127.0.0.1:${port}/api/blog/public/live-post`);
      assert.equal(live.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevSeedBlog === undefined) delete process.env.SEED_BLOG;
      else process.env.SEED_BLOG = prevSeedBlog;
    }
  });

  it('does not re-publish underscore draft folders after a SQLite wipe', () => {
    const repoBlog = path.resolve(__dirname, '..', '..', 'blog');
    assert.ok(
      fs.existsSync(path.join(repoBlog, '_welcome', 'index.html')),
      'expected blog/_welcome draft folder'
    );
    assert.equal(
      fs.existsSync(path.join(repoBlog, 'welcome', 'index.html')),
      false,
      'welcome must not remain a public static folder'
    );

    const first = makeTempDb('seed-a.sqlite');
    const seeded = first.db.prepare(`SELECT slug, published FROM blog_posts ORDER BY slug`).all();
    assert.ok(
      seeded.every((row) => row.slug !== 'welcome'),
      `welcome must not seed from _welcome; got ${JSON.stringify(seeded)}`
    );
    assert.ok(seeded.some((row) => row.slug === 'eduardo-kobra' && row.published === 1));
    first.db.close();

    // Simulate Render /tmp wipe + restart against the same static blog tree.
    const second = makeTempDb('seed-b.sqlite');
    const reseeds = second.db.prepare(`SELECT slug, published FROM blog_posts ORDER BY slug`).all();
    assert.ok(reseeds.every((row) => row.slug !== 'welcome'));
    assert.deepEqual(
      reseeds.filter((row) => row.published === 1).map((row) => row.slug),
      ['eduardo-kobra']
    );
    second.db.close();

    fs.rmSync(first.tmpDir, { recursive: true, force: true });
    fs.rmSync(second.tmpDir, { recursive: true, force: true });
  });

  it('seeds noindex posts as unpublished so public API stays empty for them', () => {
    const blogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-draft-html-'));
    const slugDir = path.join(blogDir, 'soft-draft');
    fs.mkdirSync(slugDir);
    fs.writeFileSync(
      path.join(slugDir, 'index.html'),
      `<!DOCTYPE html>
<html lang="en"><head>
  <title>Soft Draft · Murallery</title>
  <meta name="robots" content="noindex">
  <meta property="og:title" content="Soft Draft · Murallery">
  <meta property="article:published_time" content="2026-12-01">
</head><body>
  <article>
    <h1>Soft Draft</h1>
    <p class="byline">Dec 1, 2026 · @Jack</p>
    <p>Hidden from public surfaces.</p>
  </article>
</body></html>`
    );

    const prev = process.env.SEED_BLOG;
    delete process.env.SEED_BLOG;
    const { tmpDir, db } = makeTempDb('noindex.sqlite');
    // createDb already seeded from repo blog; clear and seed only our fixture.
    db.prepare('DELETE FROM blog_posts').run();
    const result = seedBlogFromStatic(db, { blogDir });
    assert.equal(result.inserted, 1);

    const row = db.prepare(`SELECT slug, published, published_at FROM blog_posts WHERE slug = ?`).get(
      'soft-draft'
    );
    assert.equal(row.published, 0);
    assert.equal(row.published_at, null);

    const publicRows = db
      .prepare(`SELECT slug FROM blog_posts WHERE published = 1`)
      .all()
      .map((r) => r.slug);
    assert.deepEqual(publicRows, []);

    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(blogDir, { recursive: true, force: true });
    if (prev === undefined) delete process.env.SEED_BLOG;
    else process.env.SEED_BLOG = prev;
  });
});
