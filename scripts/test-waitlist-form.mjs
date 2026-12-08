#!/usr/bin/env node
/**
 * Contract checks for the homepage dual-submit waitlist form.
 * Run: node scripts/test-waitlist-form.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const FORMSPREE = 'https://formspree.io/f/mjywnowo';
const WAITLIST = 'https://murallery-j0sv.onrender.com/api/waitlist';

assert.match(html, new RegExp(`action="${FORMSPREE.replace(/\./g, '\\.')}"`));
assert.match(html, /DEFAULT_FORMSPREE_URL\s*=\s*"https:\/\/formspree\.io\/f\/mjywnowo"/);
assert.match(html, /DEFAULT_WAITLIST_URL\s*=\s*"https:\/\/murallery-j0sv\.onrender\.com\/api\/waitlist"/);
assert.match(html, /Promise\.allSettled\(\[postFormspree\(email\),\s*postWaitlist\(email\)\]\)/);
assert.match(html, /var submitting = false/);
assert.match(html, /if \(submitting \|\| button\.disabled\) return/);
assert.match(html, /results\.some\(function \(result\) \{\s*return result\.status === "fulfilled"/);
assert.doesNotMatch(html, /action="https:\/\/murallery-j0sv\.onrender\.com\/api\/waitlist"/);
assert.ok(html.includes(WAITLIST), 'waitlist API URL must still be present for the JSON POST');

const require = createRequire(import.meta.url);
const { parseAllowedOrigins } = require(path.join(root, 'backend/src/middleware/cors.js'));

process.env.NODE_ENV = 'production';
delete process.env.CORS_ORIGINS;
const origins = parseAllowedOrigins();
assert.ok(origins.includes('https://murallery.com'));
assert.ok(origins.includes('https://www.murallery.com'));

console.log('ok — Formspree + waitlist dual-submit contract and CORS defaults');
