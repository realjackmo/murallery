'use strict';

/**
 * Simple in-memory sliding-window rate limiter (per key).
 * Good enough for burst protection on a warm serverless instance.
 */
function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 8 } = {}) {
  const hits = new Map();

  function prune(now) {
    for (const [key, times] of hits) {
      const next = times.filter((t) => now - t < windowMs);
      if (next.length) hits.set(key, next);
      else hits.delete(key);
    }
  }

  function check(key) {
    const now = Date.now();
    if (hits.size > 5000) prune(now);
    const times = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (times.length >= max) {
      hits.set(key, times);
      const retryAfterMs = windowMs - (now - times[0]);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }
    times.push(now);
    hits.set(key, times);
    return { allowed: true, remaining: Math.max(0, max - times.length), retryAfterSec: 0 };
  }

  function reset() {
    hits.clear();
  }

  return { check, reset, windowMs, max };
}

function clientIp(req) {
  const xf = req.headers && req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.trim()) {
    return xf.split(',')[0].trim();
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').toString();
}

module.exports = { createRateLimiter, clientIp };
