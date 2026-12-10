/**
 * Vercel build prep:
 * 1) Move the GitHub Pages admin shim so Express owns /admin.
 * 2) Copy the public static site into `public/` (Vercel outputDirectory).
 *
 * Pages/Render deploys from git unchanged (this script only runs on Vercel).
 * Backend source, api/, scripts/, env, and DB files are never copied into public/.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const adminDir = path.join(root, 'admin');
const adminDest = path.join(root, '.vercel-pages-admin-shim');
const publicDir = path.join(root, 'public');

/** Root files that belong on the static site (murallery.com). */
const ROOT_FILES = [
  'index.html',
  'privacy.html',
  'favicon.svg',
  'apple-touch-icon.png',
  'og.png',
  'robots.txt',
  'sitemap.xml',
];

/** Directories of static site assets. `admin/` is intentionally omitted. */
const ROOT_DIRS = ['blog', 'js', 'map'];

function copyFileIfPresent(name) {
  const src = path.join(root, name);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return false;
  fs.copyFileSync(src, path.join(publicDir, name));
  return true;
}

function copyDirIfPresent(name) {
  const src = path.join(root, name);
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) return false;
  fs.cpSync(src, path.join(publicDir, name), { recursive: true });
  return true;
}

if (fs.existsSync(adminDir)) {
  if (fs.existsSync(adminDest)) {
    fs.rmSync(adminDest, { recursive: true, force: true });
  }
  fs.renameSync(adminDir, adminDest);
  console.log('[vercel-prepare] Moved admin/ → .vercel-pages-admin-shim/');
} else {
  console.log('[vercel-prepare] admin/ already absent — skip');
}

if (fs.existsSync(publicDir)) {
  fs.rmSync(publicDir, { recursive: true, force: true });
}
fs.mkdirSync(publicDir, { recursive: true });

const copied = [];
for (const name of ROOT_FILES) {
  if (copyFileIfPresent(name)) copied.push(name);
}
for (const name of ROOT_DIRS) {
  if (copyDirIfPresent(name)) copied.push(`${name}/`);
}

if (!copied.includes('index.html')) {
  console.error('[vercel-prepare] Missing index.html — cannot build static output');
  process.exit(1);
}

console.log(`[vercel-prepare] Wrote public/ (${copied.join(', ')})`);
