#!/usr/bin/env node
/*
  Legacy helper kept for CI compatibility.

  The public Blog index and post pages now load from the same-origin API
  (see js/blog-index.js / js/blog-post.js). Static post cards are no longer
  generated. This script only verifies the dynamic markers exist.

  Usage: node scripts/build-blog-index.mjs
         node scripts/build-blog-index.mjs --check
*/
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = join(ROOT, 'blog', 'index.html');
const POST = join(ROOT, 'blog', 'post', 'index.html');
const CHECK = process.argv.includes('--check');

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!existsSync(INDEX)) fail('blog/index.html is missing');
if (!existsSync(POST)) fail('blog/post/index.html is missing (dynamic post page)');

const index = readFileSync(INDEX, 'utf8');
for (const needle of ['id="posts-list"', 'blog-index.js', 'blog-api.js']) {
  if (!index.includes(needle)) {
    fail(`blog/index.html missing dynamic blog marker: ${needle}`);
  }
}

if (index.includes('<!-- POSTS:START -->') || /class="post-card"/.test(index)) {
  fail('blog/index.html still has hardcoded post cards — remove them (API-driven list).');
}

const post = readFileSync(POST, 'utf8');
for (const needle of ['blog-post.js', 'blog-render.js', 'id="post-article"', 'id="post-not-found"']) {
  if (!post.includes(needle)) {
    fail(`blog/post/index.html missing marker: ${needle}`);
  }
}

const hardPost = join(ROOT, 'blog', 'eduardo-kobra', 'index.html');
if (existsSync(hardPost)) {
  const html = readFileSync(hardPost, 'utf8');
  if (/<article\b/i.test(html) && !/location\.replace|http-equiv="refresh"/i.test(html)) {
    fail('blog/eduardo-kobra/index.html still looks like a full static article; keep a redirect only.');
  }
}

if (existsSync(join(ROOT, 'blog', 'welcome', 'index.html'))) {
  fail('blog/welcome must not be a public static folder');
}
if (existsSync(join(ROOT, 'blog', '_welcome', 'index.html'))) {
  fail('blog/_welcome must not ship on Pages; seed drafts live under backend/seed/blog/');
}

console.log(
  CHECK
    ? 'OK — dynamic blog index + post page markers present'
    : 'Nothing to build — blog cards load from /api/blog/public at runtime'
);
process.exit(0);
