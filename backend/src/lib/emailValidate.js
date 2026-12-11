'use strict';

const dns = require('node:dns').promises;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Common disposable / throwaway domains — reject at signup. */
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'sharklasers.com',
  'grr.la',
  'yopmail.com',
  'tempmail.com',
  'temp-mail.org',
  'throwawaymail.com',
  '10minutemail.com',
  'trashmail.com',
  'getnada.com',
  'maildrop.cc',
  'dispostable.com',
  'fakeinbox.com',
  'mailnesia.com',
]);

/** Domains that are documentation placeholders, not real inboxes. */
const PLACEHOLDER_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'localhost',
  'invalid',
  'email.invalid',
  'test.local',
]);

/** Local-parts that are almost always placeholder spam when combined with weak domains. */
const PLACEHOLDER_LOCALS = new Set([
  'test',
  'testing',
  'asdf',
  'qwerty',
  'abc',
  'abcd',
  'none',
  'noone',
  'nobody',
  'fake',
  'invalid',
  'example',
  'sample',
  'xxx',
  'zzz',
  'foo',
  'bar',
  'baz',
]);

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function splitEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return { local: '', domain: '' };
  return { local: email.slice(0, at), domain: email.slice(at + 1) };
}

/**
 * Sync format + typo / disposable checks (no DNS).
 * Returns { ok: true, email } or { ok: false, error }.
 */
function validateEmailFormat(value, options = {}) {
  const email = normalizeEmail(value);
  if (!email || !EMAIL_RE.test(email)) {
    return { ok: false, error: 'A valid email is required.' };
  }
  if (email.length > 254) {
    return { ok: false, error: 'A valid email is required.' };
  }

  const { local, domain } = splitEmail(email);
  if (!local || !domain || local.length > 64) {
    return { ok: false, error: 'A valid email is required.' };
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { ok: false, error: 'A valid email is required.' };
  }
  if (domain.startsWith('-') || domain.endsWith('-') || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return { ok: false, error: 'A valid email is required.' };
  }
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some((p) => !p || p.length > 63)) {
    return { ok: false, error: 'A valid email is required.' };
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$/i.test(tld)) {
    return { ok: false, error: 'A valid email is required.' };
  }

  // Disposable domains always rejected (even in relaxed test mode)
  if (DISPOSABLE_DOMAINS.has(domain)) {
    return { ok: false, error: 'Please use a permanent email address.' };
  }

  const strict = options.strict !== false;
  if (strict) {
    if (PLACEHOLDER_DOMAINS.has(domain)) {
      return { ok: false, error: 'Please enter a real email address.' };
    }
    if (PLACEHOLDER_LOCALS.has(local) && (tld === 'test' || tld === 'local' || tld === 'invalid')) {
      return { ok: false, error: 'Please enter a real email address.' };
    }
    if (PLACEHOLDER_LOCALS.has(local) && PLACEHOLDER_LOCALS.has(labels[0])) {
      return { ok: false, error: 'Please enter a real email address.' };
    }
  }

  return { ok: true, email, local, domain };
}

/**
 * DNS MX (or A/AAAA fallback) sanity check. Soft-fail open on DNS errors
 * so transient resolver issues do not block real signups.
 */
async function hasMailDomain(domain, { resolveMx, resolve4, resolve6 } = {}) {
  const mxLookup = resolveMx || ((d) => dns.resolveMx(d));
  const aLookup = resolve4 || ((d) => dns.resolve4(d));
  const aaaaLookup = resolve6 || ((d) => dns.resolve6(d));

  try {
    const mx = await mxLookup(domain);
    if (Array.isArray(mx) && mx.length > 0) return true;
  } catch (err) {
    if (err && err.code && err.code !== 'ENODATA' && err.code !== 'ENOTFOUND') {
      // Transient DNS failure — allow through
      return true;
    }
  }

  try {
    const a = await aLookup(domain);
    if (Array.isArray(a) && a.length > 0) return true;
  } catch (_) {
    /* continue */
  }

  try {
    const aaaa = await aaaaLookup(domain);
    if (Array.isArray(aaaa) && aaaa.length > 0) return true;
  } catch (_) {
    /* continue */
  }

  return false;
}

/**
 * Full validation: format + disposable/fake + optional MX.
 * @param {object} [options]
 * @param {boolean} [options.checkMx=true]
 * @param {object} [options.dns] injectible dns helpers for tests
 */
async function validateWaitlistEmail(value, options = {}) {
  const checkMx = options.checkMx !== false;
  const format = validateEmailFormat(value, {
    strict: options.strict !== undefined ? options.strict : checkMx,
  });
  if (!format.ok) return format;

  if (checkMx) {
    const ok = await hasMailDomain(format.domain, options.dns || {});
    if (!ok) {
      return { ok: false, error: 'That email domain does not look reachable. Check for a typo.' };
    }
  }

  return { ok: true, email: format.email };
}

module.exports = {
  EMAIL_RE,
  normalizeEmail,
  validateEmailFormat,
  validateWaitlistEmail,
  hasMailDomain,
  DISPOSABLE_DOMAINS,
};
