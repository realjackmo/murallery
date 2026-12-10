'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const http = require('http');

const { createDb } = require('../src/db');
const { createBlogRouter, createBlogSitemapHandler } = require('../src/routes/blog');
const { seedBlogFromStatic } = require('../src/lib/seedBlog');
const { createCorsMiddleware } = require('../src/middleware/cors');
const { PUBLIC_CACHE } = require('../src/lib/blogPublic');

async function makeTempDb(fileName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murallery-blog-'));
  process.env.SQLITE_PATH = path.join(tmpDir, fileName);
  process.env.SEED_ARTISTS = '0';
  process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@murallery.test';
  process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'test-admin-password-123';
  const db = await createDb({ seedArtists: false });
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

describe('public blog published filter + draft seed', () => {
  it('public API omits unpublished posts and 404s drafts', async () => {
    const prevSeedBlog = process.env.SEED_BLOG;
    process.env.SEED_BLOG = '0';
    const { tmpDir, db } = await makeTempDb('filter.sqlite');

    await db.prepare(
      `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, datetime('now'))`
    ).run('live-post', 'Live', 'Hello **world** from the live post.', 1, new Date().toISOString());
    await db.prepare(
      `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
       VALUES (?, ?, ?, 'markdown', ?, ?, datetime('now'))`
    ).run('draft-post', 'Draft', 'body', 0, null);

    const app = express();
    app.use(createCorsMiddleware());
    app.use('/api/blog', createBlogRouter(db));
    const { baseUrl, close } = await listen(app);

    try {
      const list = await fetch(`${baseUrl}/api/blog/public`, {
        headers: { Origin: 'https://murallery.com', Accept: 'application/json' },
      });
      assert.equal(list.status, 200);
      assert.equal(list.headers.get('access-control-allow-origin'), 'https://murallery.com');
      assert.equal(list.headers.get('cache-control'), PUBLIC_CACHE);
      const body = await list.json();
      assert.deepEqual(
        body.items.map((item) => item.slug),
        ['live-post']
      );
      assert.equal(body.items[0].title, 'Live');
      assert.ok(body.items[0].excerpt);
      assert.equal(Object.prototype.hasOwnProperty.call(body.items[0], 'body'), false);

      const draft = await fetch(`${baseUrl}/api/blog/public/draft-post`);
      assert.equal(draft.status, 404);

      const live = await fetch(`${baseUrl}/api/blog/public/live-post`);
      assert.equal(live.status, 200);
      assert.equal(live.headers.get('cache-control'), PUBLIC_CACHE);
      const liveBody = await live.json();
      assert.equal(liveBody.item.slug, 'live-post');
      assert.equal(liveBody.item.body_format, 'markdown');
      assert.match(liveBody.item.body, /Hello/);
    } finally {
      await close();
      await db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevSeedBlog === undefined) delete process.env.SEED_BLOG;
      else process.env.SEED_BLOG = prevSeedBlog;
    }
  });

  it('unpublish hides a post; delete removes it; republish restores it', async () => {
    const prevSeedBlog = process.env.SEED_BLOG;
    process.env.SEED_BLOG = '0';
    const { tmpDir, db } = await makeTempDb('lifecycle.sqlite');

    const insert = db.prepare(
      `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
       VALUES (?, ?, ?, 'html', ?, ?, datetime('now'))`
    );
    const info = await insert.run(
      'lifecycle',
      'Lifecycle',
      '<p class="lede">Visible when published.</p>',
      1,
      new Date().toISOString()
    );
    const id = info.lastInsertRowid;

    const app = express();
    app.use('/api/blog', createBlogRouter(db));
    app.get('/sitemap-blog.xml', createBlogSitemapHandler(db));
    const { baseUrl, close } = await listen(app);

    try {
      let list = await fetch(`${baseUrl}/api/blog/public`);
      assert.deepEqual((await list.json()).items.map((i) => i.slug), ['lifecycle']);

      let one = await fetch(`${baseUrl}/api/blog/public/lifecycle`);
      assert.equal(one.status, 200);

      let sitemap = await fetch(`${baseUrl}/sitemap-blog.xml`);
      assert.equal(sitemap.status, 200);
      assert.match(await sitemap.text(), /slug=lifecycle/);

      await db.prepare(
        `UPDATE blog_posts SET published = 0, published_at = NULL, updated_at = datetime('now') WHERE id = ?`
      ).run(id);

      list = await fetch(`${baseUrl}/api/blog/public`);
      assert.deepEqual((await list.json()).items, []);
      one = await fetch(`${baseUrl}/api/blog/public/lifecycle`);
      assert.equal(one.status, 404);
      sitemap = await fetch(`${baseUrl}/sitemap-blog.xml`);
      assert.equal((await sitemap.text()).includes('lifecycle'), false);

      await db.prepare(`DELETE FROM blog_posts WHERE id = ?`).run(id);
      one = await fetch(`${baseUrl}/api/blog/public/lifecycle`);
      assert.equal(one.status, 404);

      await insert.run(
        'lifecycle',
        'Lifecycle',
        '<p class="lede">Back again.</p>',
        1,
        new Date().toISOString()
      );
      list = await fetch(`${baseUrl}/api/blog/public`);
      assert.deepEqual((await list.json()).items.map((i) => i.slug), ['lifecycle']);
      one = await fetch(`${baseUrl}/api/blog/public/lifecycle`);
      assert.equal(one.status, 200);
    } finally {
      await close();
      await db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevSeedBlog === undefined) delete process.env.SEED_BLOG;
      else process.env.SEED_BLOG = prevSeedBlog;
    }
  });

  it('seeds from backend/seed/blog and skips underscore drafts', async () => {
    const seedBlog = path.resolve(__dirname, '..', 'seed', 'blog');
    assert.ok(
      fs.existsSync(path.join(seedBlog, 'eduardo-kobra', 'index.html')),
      'expected backend/seed/blog/eduardo-kobra'
    );
    assert.ok(
      fs.existsSync(path.join(seedBlog, '_welcome', 'index.html')),
      'expected backend/seed/blog/_welcome draft archive'
    );
    assert.equal(
      fs.existsSync(path.join(__dirname, '..', '..', 'blog', 'welcome', 'index.html')),
      false,
      'welcome must not remain a public static folder'
    );
    assert.equal(
      fs.existsSync(path.join(__dirname, '..', '..', 'blog', '_welcome', 'index.html')),
      false,
      'Pages must not ship blog/_welcome'
    );

    const first = await makeTempDb('seed-a.sqlite');
    const seeded = await first.db
      .prepare(`SELECT slug, published FROM blog_posts ORDER BY slug`)
      .all();
    assert.ok(
      seeded.every((row) => row.slug !== 'welcome'),
      `welcome must not seed from _welcome; got ${JSON.stringify(seeded)}`
    );
    assert.ok(seeded.some((row) => row.slug === 'eduardo-kobra' && row.published === 1));
    const kobra = await first.db
      .prepare(`SELECT title FROM blog_posts WHERE slug = ?`)
      .get('eduardo-kobra');
    assert.equal(kobra.title.includes('· Murallery'), false);
    await first.db.close();

    const second = await makeTempDb('seed-b.sqlite');
    const reseeds = await second.db
      .prepare(`SELECT slug, published FROM blog_posts ORDER BY slug`)
      .all();
    assert.ok(reseeds.every((row) => row.slug !== 'welcome'));
    assert.deepEqual(
      reseeds.filter((row) => row.published === 1).map((row) => row.slug),
      ['eduardo-kobra']
    );
    await second.db.close();

    fs.rmSync(first.tmpDir, { recursive: true, force: true });
    fs.rmSync(second.tmpDir, { recursive: true, force: true });
  });

  it('seeds noindex posts as unpublished so public API stays empty for them', async () => {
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
    const { tmpDir, db } = await makeTempDb('noindex.sqlite');
    await db.prepare('DELETE FROM blog_posts').run();
    const result = await seedBlogFromStatic(db, { blogDir });
    assert.equal(result.inserted, 1);

    const row = await db.prepare(`SELECT slug, published, published_at FROM blog_posts WHERE slug = ?`).get(
      'soft-draft'
    );
    assert.equal(row.published, 0);
    assert.equal(row.published_at, null);

    const publicRows = (await db
      .prepare(`SELECT slug FROM blog_posts WHERE published = 1`)
      .all()).map((r) => r.slug);
    assert.deepEqual(publicRows, []);

    await db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(blogDir, { recursive: true, force: true });
    if (prev === undefined) delete process.env.SEED_BLOG;
    else process.env.SEED_BLOG = prev;
  });
});
