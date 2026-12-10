'use strict';

const express = require('express');
const { requireAdmin } = require('../middleware/requireAuth');
const {
  formatPublicListItem,
  formatPublicItem,
  setPublicCache,
  buildBlogSitemapXml,
} = require('../lib/blogPublic');

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function slugify(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

async function listPublishedRows(db) {
  return await db
      .prepare(
      `SELECT id, slug, title, body, body_format, published_at, created_at, updated_at
       FROM blog_posts
       WHERE published = 1
       ORDER BY datetime(COALESCE(published_at, created_at)) DESC, id DESC`
    )
    .all();
}

function createBlogSitemapHandler(db) {
  return async function blogSitemapHandler(req, res, next) {
    const rows = await listPublishedRows(db);
    setPublicCache(res);
    res.type('application/xml').send(buildBlogSitemapXml(rows));
  };
}

function createBlogRouter(db) {
  const router = express.Router();

  // Public: published posts for the GitHub Pages blog UI
  router.get('/public', async (req, res, next) => {
    setPublicCache(res);
    res.json({ items: (await listPublishedRows(db)).map(formatPublicListItem) });
  });

  router.get('/public/:slug', async (req, res, next) => {
    const row =  await db
      .prepare(
        `SELECT id, slug, title, body, body_format, published_at, created_at, updated_at
         FROM blog_posts
         WHERE slug = ? AND published = 1`
      )
      .get(req.params.slug);
    if (!row) return res.status(404).json({ error: 'Not found.' });
    setPublicCache(res);
    res.json({ item: formatPublicItem(row) });
  });

  // Published-only blog URLs for search engines (also mounted at /sitemap-blog.xml)
  router.get('/sitemap.xml', createBlogSitemapHandler(db));

  router.get('/', requireAdmin, async (req, res, next) => {
    const rows =  await db
      .prepare(
        `SELECT id, slug, title, body, body_format, published, published_at, created_at, updated_at
         FROM blog_posts
         ORDER BY datetime(updated_at) DESC, id DESC`
      )
      .all();
    res.json({ items: rows });
  });

  router.get('/:id', requireAdmin, async (req, res, next) => {
    const row =  await db
      .prepare(
        `SELECT id, slug, title, body, body_format, published, published_at, created_at, updated_at
         FROM blog_posts WHERE id = ?`
      )
      .get(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'Not found.' });
    res.json({ item: row });
  });

  router.post('/', requireAdmin, async (req, res, next) => {
    const title = String((req.body && req.body.title) || '').trim();
    let slug = String((req.body && req.body.slug) || '').trim().toLowerCase() || slugify(title);
    const body = String((req.body && req.body.body) || '');
    const bodyFormat =
      req.body && req.body.body_format === 'html' ? 'html' : 'markdown';
    const published = req.body && (req.body.published === true || req.body.published === 1) ? 1 : 0;

    if (!title) return res.status(400).json({ error: 'Title is required.' });
    if (!slug || !SLUG_RE.test(slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }

    const publishedAt = published
      ? (req.body && req.body.published_at) || new Date().toISOString()
      : null;

    try {
      const info =  await db
      .prepare(
          `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
        )
        .run(slug, title, body, bodyFormat, published, publishedAt);

      const item =  await db
      .prepare(
          `SELECT id, slug, title, body, body_format, published, published_at, created_at, updated_at
           FROM blog_posts WHERE id = ?`
        )
        .get(info.lastInsertRowid);

      return res.status(201).json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'A post with that slug already exists.' });
      }
      throw err;
    }
  });

  router.put('/:id', requireAdmin, async (req, res, next) => {
    const id = Number(req.params.id);
    const existing = await db.prepare(`SELECT * FROM blog_posts WHERE id = ?`).get(id);
    if (!existing) return res.status(404).json({ error: 'Not found.' });

    const title =
      req.body && req.body.title != null
        ? String(req.body.title).trim()
        : existing.title;
    let slug =
      req.body && req.body.slug != null
        ? String(req.body.slug).trim().toLowerCase()
        : existing.slug;
    const body =
      req.body && req.body.body != null ? String(req.body.body) : existing.body;
    const bodyFormat =
      req.body && req.body.body_format === 'html'
        ? 'html'
        : req.body && req.body.body_format === 'markdown'
          ? 'markdown'
          : existing.body_format;

    let published = existing.published;
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'published')) {
      published = req.body.published === true || req.body.published === 1 ? 1 : 0;
    }

    let publishedAt = existing.published_at;
    if (published && !publishedAt) {
      publishedAt = (req.body && req.body.published_at) || new Date().toISOString();
    }
    if (!published) {
      publishedAt = req.body && req.body.published_at != null ? req.body.published_at : null;
    } else if (req.body && req.body.published_at) {
      publishedAt = req.body.published_at;
    }

    if (!title) return res.status(400).json({ error: 'Title is required.' });
    if (!slug || !SLUG_RE.test(slug)) {
      return res.status(400).json({ error: 'Slug must be lowercase letters, numbers, and hyphens.' });
    }

    try {
      await db.prepare(
        `UPDATE blog_posts
         SET slug = ?, title = ?, body = ?, body_format = ?, published = ?, published_at = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(slug, title, body, bodyFormat, published, publishedAt, id);

      const item =  await db
      .prepare(
          `SELECT id, slug, title, body, body_format, published, published_at, created_at, updated_at
           FROM blog_posts WHERE id = ?`
        )
        .get(id);

      return res.json({ item });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'A post with that slug already exists.' });
      }
      throw err;
    }
  });

  router.delete('/:id', requireAdmin, async (req, res, next) => {
    const id = Number(req.params.id);
    const result = await db.prepare(`DELETE FROM blog_posts WHERE id = ?`).run(id);
    if (result.changes === 0) return res.status(404).json({ error: 'Not found.' });
    res.json({ ok: true });
  });

  return router;
}

module.exports = { createBlogRouter, createBlogSitemapHandler, slugify };
