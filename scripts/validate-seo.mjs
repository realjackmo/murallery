#!/usr/bin/env node
/**
 * Lightweight SEO checks for the public Pages site.
 * Run: node scripts/validate-seo.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  return blocks.map((m) => {
    const raw = m[1].trim();
    if (!raw || raw === '{}') return null;
    return JSON.parse(raw);
  }).filter(Boolean);
}

function assertMeta(html, file, checks) {
  for (const [label, re] of checks) {
    assert.match(html, re, `${file}: missing ${label}`);
  }
}

const pages = [
  {
    file: 'index.html',
    title: /<title>Murallery · The city is the gallery<\/title>/,
    canonical: /rel="canonical" href="https:\/\/murallery\.com\/"/,
    jsonLdType: 'Organization'
  },
  {
    file: 'blog/index.html',
    title: /<title>Blog · Murallery<\/title>/,
    canonical: /rel="canonical" href="https:\/\/murallery\.com\/blog\/"/,
    jsonLdType: null
  },
  {
    file: 'blog/post/index.html',
    title: /<title>Blog · Murallery<\/title>/,
    canonical: /id="canonical" rel="canonical"/,
    jsonLdType: null,
    dynamic: true
  },
  {
    file: 'map/index.html',
    title: /<title>Map · Murallery<\/title>/,
    canonical: /rel="canonical" href="https:\/\/murallery\.com\/map\/"/,
    jsonLdType: null
  },
  {
    file: 'privacy.html',
    title: /<title>Privacy &amp; cookies · Murallery<\/title>/,
    canonical: /rel="canonical" href="https:\/\/murallery\.com\/privacy\.html"/,
    jsonLdType: null
  }
];

for (const page of pages) {
  const html = read(page.file);
  assert.match(html, page.title, `${page.file}: title`);
  assert.match(html, page.canonical, `${page.file}: canonical`);
  assertMeta(html, page.file, [
    ['description', /<meta name="description" content="/],
    ['og:title', /property="og:title"/],
    ['og:description', /property="og:description"/],
    ['og:image', /property="og:image" content="https:\/\/murallery\.com\/og\.png"/],
    ['og:url', /property="og:url"/],
    ['twitter:card', /name="twitter:card" content="summary_large_image"/],
    ['twitter:title', /name="twitter:title"/],
    ['twitter:description', /name="twitter:description"/],
    ['twitter:image', /name="twitter:image" content="https:\/\/murallery\.com\/og\.png"/],
    ['favicon', /rel="icon" href="\/favicon\.svg"/],
    ['site-config.js', /src="\/js\/site-config\.js"/],
    ['gtm-boot.js', /src="\/js\/gtm-boot\.js"/],
    ['site.js', /src="\/js\/site\.js"/],
    ['gtm noscript', /ns\.html\?id=GTM-M6NQDDNB/],
    ['privacy footer', /href="\/privacy\.html"/],
    ['footer social host', /data-footer-social/]
  ]);

  if (page.dynamic) {
    assert.match(html, /blog-post\.js/, `${page.file}: blog-post.js`);
    assert.match(html, /name="robots" content="noindex"/, `${page.file}: default noindex until loaded`);
  }

  if (page.jsonLdType) {
    const ld = extractJsonLd(html);
    assert.ok(ld.length, `${page.file}: expected JSON-LD`);
    assert.equal(ld[0]['@type'], page.jsonLdType, `${page.file}: JSON-LD @type`);
  }
}

const sitemap = read('sitemap.xml');
assert.match(sitemap, /xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/);
for (const loc of [
  'https://murallery.com/',
  'https://murallery.com/blog/',
  'https://murallery.com/map/',
  'https://murallery.com/privacy.html'
]) {
  assert.ok(sitemap.includes(`<loc>${loc}</loc>`), `sitemap missing ${loc}`);
}
assert.equal(
  sitemap.includes('https://murallery.com/blog/eduardo-kobra/'),
  false,
  'static sitemap must omit per-post URLs (those come from /sitemap-blog.xml)'
);
assert.equal(
  sitemap.includes('https://murallery.com/blog/welcome/'),
  false,
  'sitemap must omit draft/unpublished welcome post'
);
assert.doesNotMatch(sitemap, /\/admin/i);
assert.doesNotMatch(sitemap, /artists/i);

assert.equal(
  fs.existsSync(path.join(root, 'blog', 'welcome', 'index.html')),
  false,
  'blog/welcome must not be a public static folder'
);
assert.equal(
  fs.existsSync(path.join(root, 'blog', '_welcome', 'index.html')),
  false,
  'blog/_welcome must not ship on Pages'
);
assert.ok(
  fs.existsSync(path.join(root, 'backend', 'seed', 'blog', 'eduardo-kobra', 'index.html')),
  'seed HTML for eduardo-kobra lives under backend/seed/blog'
);

const robots = read('robots.txt');
assert.match(robots, /Sitemap:\s*https:\/\/murallery\.com\/sitemap\.xml/);
assert.match(robots, /Sitemap:\s*https:\/\/murallery\.com\/sitemap-blog\.xml/);
assert.doesNotMatch(robots, /onrender\.com/);
assert.match(robots, /Disallow:\s*\/admin\/?/);

const blogIndex = read('blog/index.html');
assert.match(blogIndex, /id="posts-list"/);
assert.doesNotMatch(blogIndex, /class="post-card"/);
assert.match(blogIndex, /href="\/map\/"/, 'blog nav should include Map');

const mapIndex = read('map/index.html');
assert.match(mapIndex, /id="public-map"/);
assert.match(mapIndex, /leaflet@1\.9\.4/);
assert.match(mapIndex, /integrity="sha384-/);
assert.match(mapIndex, /OpenStreetMap/);
assert.match(mapIndex, /map-api\.js/);
assert.match(mapIndex, /map-page\.js/);
assert.match(mapIndex, /href="\/blog\/"/, 'map nav should include Blog');
const mapPageJs = read('js/map-page.js');
assert.match(mapPageJs, /tile\.openstreetmap\.org/);
assert.match(mapPageJs, /OpenStreetMap/);

const home = read('index.html');
assert.match(home, /href="\/map\/"/, 'home nav should include Map');

const og = fs.readFileSync(path.join(root, 'og.png'));
assert.equal(og[0], 0x89);
assert.equal(og[1], 0x50);
const width = og.readUInt32BE(16);
const height = og.readUInt32BE(20);
assert.equal(width, 1200, 'og.png width');
assert.equal(height, 630, 'og.png height');

console.log('ok — sitemap, robots, meta, dynamic blog markers, favicon, og.png 1200x630');
