'use strict';

const fs = require('fs');
const path = require('path');

// Prefer backend/seed/blog so GitHub Pages no longer ships full post HTML.
const DEFAULT_BLOG_DIR = path.resolve(__dirname, '..', '..', 'seed', 'blog');

function unesc(value) {
  return String(value || '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function meta(html, attr, name) {
  const re = new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]*>`, 'gi');
  return [...html.matchAll(re)]
    .map((m) => {
      const c = m[0].match(/content=["']([^"']*)["']/i);
      return c ? unesc(c[1]).trim() : '';
    })
    .filter(Boolean);
}

function text(htmlish) {
  return unesc(
    String(htmlish || '')
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function siteOrigin() {
  const raw = (process.env.SITE_URL || 'https://murallery.com').trim().replace(/\/$/, '');
  return raw || 'https://murallery.com';
}

function rewriteAssetUrls(bodyHtml, slug) {
  const base = `${siteOrigin()}/blog/${slug}/`;
  return String(bodyHtml || '').replace(
    /\b(src|href)=["'](?!https?:|\/\/|data:|mailto:|#|\/)([^"']+)["']/gi,
    (_, attr, rel) => `${attr}="${base}${rel.replace(/^\.\//, '')}"`
  );
}

function extractArticleBody(html) {
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (!articleMatch) return '';
  let inner = articleMatch[1];
  // Drop chrome that belongs to the static page shell.
  inner = inner.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/i, '');
  inner = inner.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/i, '');
  inner = inner.replace(/<p\b[^>]*class=["'][^"']*\bbyline\b[^"']*["'][^>]*>[\s\S]*?<\/p>/i, '');
  return inner.trim();
}

function isDraftHtml(html) {
  return /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html);
}

function readStaticPost(blogDir, slug) {
  const file = path.join(blogDir, slug, 'index.html');
  if (!fs.existsSync(file)) return null;
  const html = fs.readFileSync(file, 'utf8');
  // Underscore / dot draft folders are skipped by the caller. Posts marked
  // noindex still seed into admin, but as unpublished so Render /tmp resets
  // cannot re-publish them on the public API.
  const draft = isDraftHtml(html);

  const og = meta(html, 'property', 'og:title')[0];
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1];
  const title = (og || (h1 && text(h1)) || slug).replace(
    /\s*·\s*Murallery(?:\s+(?:Blog|Journal))?\s*$/i,
    ''
  );
  const publishedAt =
    meta(html, 'property', 'article:published_time')[0] || null;
  const bodyRaw = extractArticleBody(html);
  if (!title || !bodyRaw) return null;

  const published = draft ? 0 : 1;
  return {
    slug,
    title,
    body: rewriteAssetUrls(bodyRaw, slug),
    body_format: 'html',
    published,
    published_at:
      published && publishedAt
        ? new Date(`${publishedAt.length === 10 ? `${publishedAt}T12:00:00.000Z` : publishedAt}`).toISOString()
        : published
          ? new Date().toISOString()
          : null,
  };
}

function resolveBlogDir(options = {}) {
  if (options.blogDir) return options.blogDir;
  if (process.env.BLOG_SEED_DIR) {
    return path.isAbsolute(process.env.BLOG_SEED_DIR)
      ? process.env.BLOG_SEED_DIR
      : path.resolve(__dirname, '..', '..', process.env.BLOG_SEED_DIR);
  }
  return DEFAULT_BLOG_DIR;
}

/**
 * Insert static Blog posts (blog/<slug>/index.html) that are missing from
 * blog_posts. Never overwrites an existing slug (admin edits win).
 */
function seedBlogFromStatic(db, options = {}) {
  if (process.env.SEED_BLOG === '0') {
    return { inserted: 0, skipped: 0, missingDir: false };
  }

  const blogDir = resolveBlogDir(options);
  if (!fs.existsSync(blogDir)) {
    console.warn(`[db] Blog seed directory missing at ${blogDir}`);
    return { inserted: 0, skipped: 0, missingDir: true };
  }

  const slugs = fs
    .readdirSync(blogDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();

  const insert = db.prepare(
    `INSERT INTO blog_posts (slug, title, body, body_format, published, published_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
  );
  const exists = db.prepare(`SELECT 1 AS ok FROM blog_posts WHERE slug = ?`);

  let inserted = 0;
  let skipped = 0;

  const tx = db.transaction(() => {
    for (const slug of slugs) {
      if (exists.get(slug)) {
        skipped += 1;
        continue;
      }
      const post = readStaticPost(blogDir, slug);
      if (!post) {
        skipped += 1;
        continue;
      }
      insert.run(
        post.slug,
        post.title,
        post.body,
        post.body_format,
        post.published,
        post.published_at
      );
      inserted += 1;
    }
  });

  tx();

  if (inserted > 0) {
    console.log(`[db] Seeded ${inserted} blog post${inserted === 1 ? '' : 's'} from ${blogDir}`);
  }

  return { inserted, skipped, missingDir: false, blogDir };
}

module.exports = {
  seedBlogFromStatic,
  readStaticPost,
  resolveBlogDir,
  DEFAULT_BLOG_DIR,
};
