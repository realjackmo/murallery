/**
 * Vercel build prep: move the GitHub Pages admin shim so Express owns /admin.
 * Pages deploys from git unchanged (this script only runs on Vercel).
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const adminDir = path.join(root, 'admin');
const dest = path.join(root, '.vercel-pages-admin-shim');

if (fs.existsSync(adminDir)) {
  if (fs.existsSync(dest)) {
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.renameSync(adminDir, dest);
  console.log('[vercel-prepare] Moved admin/ → .vercel-pages-admin-shim/');
} else {
  console.log('[vercel-prepare] admin/ already absent — skip');
}
