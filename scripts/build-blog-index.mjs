#!/usr/bin/env node
/*
  Murallery Blog: rebuild the post cards in blog/index.html and sync
  blog post URLs in sitemap.xml.

  Usage (from the repo root):   node scripts/build-blog-index.mjs
  Check only (CI):              node scripts/build-blog-index.mjs --check

  Scans blog/<slug>/index.html and rewrites the block between:
    <!-- POSTS:START --> … <!-- POSTS:END -->

  Metadata from each post <head>:
    <meta name="author" content="Jack Molchanov">
    <meta property="article:published_time" content="2026-12-01">
    <meta name="description" content="One-sentence summary shown on the card">
  Fallbacks: title from og:title or <h1>; date from the visible byline.
  Drafts are skipped from the public index and sitemap:
    - folder names starting with `_` (e.g. blog/_welcome/)
    - posts with <meta name="robots" content="noindex">
*/
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLOG = join(ROOT, 'blog');
const INDEX = join(BLOG, 'index.html');
const SITEMAP = join(ROOT, 'sitemap.xml');
const CHECK = process.argv.includes('--check');
const SITE = 'https://murallery.com';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const unesc = (s) =>
  String(s ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

function meta(html, attr, name) {
  const re = new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]*>`, 'gi');
  return [...html.matchAll(re)]
    .map((m) => {
      const c = m[0].match(/content=["']([^"']*)["']/i);
      return c ? unesc(c[1]).trim() : '';
    })
    .filter(Boolean);
}
const text = (s) =>
  unesc(
    s
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

function parseByline(html) {
  const m = html.match(/<p class="byline">([\s\S]*?)<\/p>/i);
  if (!m) return {};
  const [d] = text(m[1])
    .split('·')
    .map((x) => x && x.trim());
  const date =
    d && !Number.isNaN(Date.parse(d + ' UTC'))
      ? new Date(Date.parse(d + ' UTC')).toISOString().slice(0, 10)
      : '';
  return { date };
}

function isDraftHtml(html) {
  return /<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html);
}

function readPost(slug) {
  const file = join(BLOG, slug, 'index.html');
  if (!existsSync(file)) return null;
  const html = readFileSync(file, 'utf8');
  if (isDraftHtml(html)) return null;
  const by = parseByline(html);
  const og = meta(html, 'property', 'og:title')[0];
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1];
  const title = (og || (h1 && text(h1)) || slug).replace(/\s*·\s*Murallery(?:\s+(?:Blog|Journal))?\s*$/i, '');
  const date = meta(html, 'property', 'article:published_time')[0]?.slice(0, 10) || by.date || '';
  const excerpt = meta(html, 'name', 'description')[0] || '';
  if (!date) console.warn(`! ${slug}: no date found (add <meta property="article:published_time">)`);
  return { slug, href: `/blog/${slug}/`, title, date, excerpt };
}

function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function listPublishedPosts() {
  return readdirSync(BLOG, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => readPost(d.name))
    .filter(Boolean)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
}

function buildSitemap(posts) {
  const staticUrls = [
    { loc: `${SITE}/`, changefreq: 'weekly', priority: '1.0' },
    { loc: `${SITE}/blog/`, changefreq: 'weekly', priority: '0.8' },
  ];
  const postUrls = posts.map((p) => ({
    loc: `${SITE}${p.href}`,
    changefreq: 'monthly',
    priority: '0.7',
  }));
  const trailing = [{ loc: `${SITE}/privacy.html`, changefreq: 'yearly', priority: '0.3' }];

  const entries = [...staticUrls, ...postUrls, ...trailing]
    .map(
      (u) => `  <url>
    <loc>${u.loc}</loc>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

const posts = listPublishedPosts();

const cards = posts
  .map(
    (p) => `        <a class="post-card" href="${esc(p.href)}">
          <p class="meta">${esc(fmtDate(p.date))}</p>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.excerpt || 'Read the article.')}</p>
        </a>`
  )
  .join('\n');

let index = readFileSync(INDEX, 'utf8');
const markerRe = /<!-- POSTS:START -->[\s\S]*?<!-- POSTS:END -->/;
if (!markerRe.test(index)) {
  console.error('Could not find <!-- POSTS:START --> … <!-- POSTS:END --> markers in blog/index.html');
  process.exit(1);
}
const block = `<!-- POSTS:START -->\n${cards}\n        <!-- POSTS:END -->`;
const nextIndex = index.replace(markerRe, block);

if (!existsSync(SITEMAP)) {
  console.error('sitemap.xml is missing at repo root');
  process.exit(1);
}
const nextSitemap = buildSitemap(posts);
const currentSitemap = readFileSync(SITEMAP, 'utf8');

if (CHECK) {
  let failed = false;
  if (nextIndex !== index) {
    console.error('blog/index.html is out of date. Run: node scripts/build-blog-index.mjs');
    failed = true;
  }
  if (nextSitemap !== currentSitemap) {
    console.error('sitemap.xml is out of date. Run: node scripts/build-blog-index.mjs');
    failed = true;
  }
  if (failed) process.exit(1);
  console.log(`OK — ${posts.length} published post card${posts.length === 1 ? '' : 's'} + sitemap up to date`);
  process.exit(0);
}

writeFileSync(INDEX, nextIndex);
writeFileSync(SITEMAP, nextSitemap);
console.log(
  `Updated blog/index.html and sitemap.xml with ${posts.length} published post${posts.length === 1 ? '' : 's'}`
);
