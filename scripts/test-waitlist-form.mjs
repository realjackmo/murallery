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
const WAITLIST = '/api/waitlist';

assert.match(html, new RegExp(`action="${FORMSPREE.replace(/\./g, '\\.')}"`));
assert.match(html, /DEFAULT_FORMSPREE_URL\s*=\s*"https:\/\/formspree\.io\/f\/mjywnowo"/);
assert.match(html, /DEFAULT_WAITLIST_URL\s*=\s*"\/api\/waitlist"/);
assert.match(html, /Promise\.allSettled\(\[postFormspree\(email\),\s*postWaitlist\(email\)\]\)/);
assert.match(html, /var submitting = false/);
assert.match(html, /if \(submitting \|\| button\.disabled\) return/);
assert.match(html, /results\.some\(function \(result\) \{\s*return result\.status === "fulfilled"/);
assert.match(html, /track\("waitlist_submit"\)/);
assert.match(html, /track\("waitlist_success"\)/);
assert.match(html, /track\("waitlist_error"\)/);
assert.match(html, /payload\.utm\s*=\s*utm/);
assert.match(html, /Formspree body stays email/);
assert.doesNotMatch(html, /action="\/api\/waitlist"/);
assert.ok(html.includes(WAITLIST), 'waitlist API URL must still be present for the JSON POST');
assert.doesNotMatch(html, /onrender\.com/);
assert.ok(html.includes('src="/js/site-config.js"'), 'homepage must load site-config.js');
assert.ok(html.includes('src="/js/gtm-boot.js"'), 'homepage must load gtm-boot.js');
assert.ok(html.includes('src="/js/site.js"'), 'homepage must load shared site.js');
assert.match(html, /ns\.html\?id=GTM-M6NQDDNB/);

const configJs = fs.readFileSync(path.join(root, 'js/site-config.js'), 'utf8');
assert.match(configJs, /GTM_CONTAINER_ID\s*=\s*"GTM-M6NQDDNB"/);
assert.match(configJs, /GA4_MEASUREMENT_ID\s*=\s*"G-XXXXXXXXXX"/);
assert.match(configJs, /instagram:\s*""/);
assert.match(configJs, /var API_BASE = "";/);
assert.doesNotMatch(configJs, /onrender\.com/);

const gtmBoot = fs.readFileSync(path.join(root, 'js/gtm-boot.js'), 'utf8');
assert.match(gtmBoot, /consent",\s*"default"/);
assert.match(gtmBoot, /analytics_storage:\s*"denied"/);
assert.match(gtmBoot, /googletagmanager\.com\/gtm\.js\?id=/);

const siteJs = fs.readFileSync(path.join(root, 'js/site.js'), 'utf8');
assert.ok(siteJs.includes('murallery_cookie_consent'), 'consent localStorage key');
assert.ok(siteJs.includes('murallery_utm'), 'utm sessionStorage key');
assert.ok(siteJs.includes("dataLayer.push(payload)"), 'waitlist events push to dataLayer');
assert.ok(siteJs.includes('if (isGtmEnabled()) return'), 'standalone GA4 disabled when GTM present');

const require = createRequire(import.meta.url);
const { parseAllowedOrigins } = require(path.join(root, 'backend/src/middleware/cors.js'));

process.env.NODE_ENV = 'production';
delete process.env.CORS_ORIGINS;
const origins = parseAllowedOrigins();
assert.ok(origins.includes('https://murallery.com'));
assert.ok(origins.includes('https://www.murallery.com'));

console.log('ok — Formspree + waitlist dual-submit contract, GTM hooks, and CORS defaults');
