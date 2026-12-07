#!/usr/bin/env node
/*
  Murallery Journal: rebuild the post list in blog/index.html.

  Usage (from the repo root):   node scripts/build-blog-index.mjs
  Check only (CI):              node scripts/build-blog-index.mjs --check

  It scans blog/<slug>/index.html, reads each post's metadata and rewrites the
  parts of blog/index.html between these markers:
    <!-- POSTS:START --> … <!-- POSTS:END -->        table rows
    <!-- AUTHORS:START --> … <!-- AUTHORS:END -->    author dropdown options
    <!-- COUNT:START --> … <!-- COUNT:END -->        "3 posts"

  Metadata it reads from each post (add these to the <head> of every new post):
    <meta name="author" content="Jack Molchanov">
    <meta property="article:published_time" content="2026-12-01">
    <meta name="description" content="One-sentence summary shown in the list">
    <meta property="article:tag" content="Artists">        (optional, repeatable)
  Fallbacks: title from og:title or <h1>; date and author from the visible byline
  "Dec 1, 2026 · @Jack Molchanov". Posts with <meta name="robots" content="noindex">
  are treated as drafts and left out. No dependencies.
*/
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLOG = join(ROOT, 'blog');
const INDEX = join(BLOG, 'index.html');
const CHECK = process.argv.includes('--check');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) =>
  String(s ?? '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function meta(html, attr, name) {
  const re = new RegExp(`<meta[^>]+${attr}=["']${name}["'][^>]*>`, 'gi');
  return [...html.matchAll(re)].map((m) => {
    const c = m[0].match(/content=["']([^"']*)["']/i);
    return c ? unesc(c[1]).trim() : '';
  }).filter(Boolean);
}
const text = (s) => unesc(s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function parseByline(html) {
  const m = html.match(/<p class="byline">([\s\S]*?)<\/p>/i);
  if (!m) return {};
  const [d, a] = text(m[1]).split('·').map((x) => x && x.trim());
  const date = d && !Number.isNaN(Date.parse(d + ' UTC')) ? new Date(Date.parse(d + ' UTC')).toISOString().slice(0, 10) : '';
  return { date, author: a ? a.replace(/^@/, '') : '' };
}

function readPost(slug) {
  const file = join(BLOG, slug, 'index.html');
  if (!existsSync(file)) return null;
  const html = readFileSync(file, 'utf8');
  if (/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html)) return null; // draft
  const by = parseByline(html);
  const og = meta(html, 'property', 'og:title')[0];
  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1];
  const title = (og || (h1 && text(h1)) || slug).replace(/\s*·\s*Murallery Journal\s*$/i, '');
  const date = meta(html, 'property', 'article:published_time')[0]?.slice(0, 10) || by.date || '';
  const author = meta(html, 'name', 'author')[0] || by.author || 'Murallery';
  const excerpt = meta(html, 'name', 'description')[0] || '';
  const tags = meta(html, 'property', 'article:tag');
  const body = (html.match(/<main[\s\S]*?<\/main>/i) || [html])[0];
  const words = text(body).split(' ').length;
  const minutes = Math.max(1, Math.round(words / 220));
  if (!date) console.warn(`! ${slug}: no date found (add <meta property="article:published_time">)`);
  return { slug, href: `/blog/${slug}/`, title, date, author, excerpt, tags, minutes };
}

function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}
const initials = (name) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'M';

const posts = readdirSync(BLOG, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
  .map((d) => readPost(d.name))
  .filter(Boolean)
  .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));

const rows = posts.map((p) => {
  const search = [p.title, p.excerpt, p.author, ...p.tags].join(' ');
  const tags = p.tags.length ? `<ul class="tags">${p.tags.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  return `          <tr class="post-row" data-href="${esc(p.href)}" data-date="${esc(p.date)}" data-title="${esc(p.title)}" data-author="${esc(p.author)}" data-minutes="${p.minutes}" data-search="${esc(search)}">
            <td class="col-date"><time datetime="${esc(p.date)}">${esc(fmtDate(p.date))}</time></td>
            <td class="col-title"><a href="${esc(p.href)}">${esc(p.title)}</a>${p.excerpt ? `<p class="excerpt">${esc(p.excerpt)}</p>` : ''}${tags}</td>
            <td class="col-author"><span class="author"><span class="avatar" aria-hidden="true">${esc(initials(p.author))}</span>${esc(p.author)}</span></td>
            <td class="col-read num">${p.minutes} min</td>
          </tr>`;
}).join('\n');

const byAuthor = new Map();
posts.forEach((p) => byAuthor.set(p.author, (byAuthor.get(p.author) || 0) + 1));
const authors = [`<option value="">All authors (${posts.length})</option>`,
  ...[...byAuthor].sort((a, b) => a[0].localeCompare(b[0])).map(([a, n]) => `<option value="${esc(a)}">${esc(a)} (${n})</option>`)].join('');
const countText = `${posts.length} ${posts.length === 1 ? 'post' : 'posts'}`;

const before = readFileSync(INDEX, 'utf8');
const swap = (src, name, value) => {
  const re = new RegExp(`(<!-- ${name}:START -->)[\\s\\S]*?(<!-- ${name}:END -->)`);
  if (!re.test(src)) throw new Error(`Marker ${name} not found in blog/index.html`);
  return src.replace(re, `$1${value}$2`);
};
let after = swap(before, 'POSTS', `\n${rows}\n          `);
after = swap(after, 'AUTHORS', authors);
after = swap(after, 'COUNT', countText);

if (CHECK) {
  if (after !== before) {
    console.error('blog/index.html is out of date. Run: node scripts/build-blog-index.mjs');
    process.exit(1);
  }
  console.log(`blog/index.html is up to date (${countText}).`);
} else {
  writeFileSync(INDEX, after);
  console.log(`Wrote blog/index.html: ${countText}`);
  posts.forEach((p) => console.log(`  ${p.date || '????-??-??'}  ${p.author.padEnd(18)} ${p.title}`));
}
