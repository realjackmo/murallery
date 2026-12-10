'use strict';

const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=30';
const PIN_STATUSES = new Set(['published', 'draft']);

function siteOrigin() {
  const raw = (process.env.SITE_URL || 'https://murallery.com').trim().replace(/\/$/, '');
  return raw || 'https://murallery.com';
}

function apiOrigin() {
  const raw = (process.env.BASE_URL || '').trim().replace(/\/$/, '');
  return raw || '';
}

function setPublicCache(res) {
  res.setHeader('Cache-Control', PUBLIC_CACHE);
  res.setHeader('Vary', 'Origin');
}

function sanitizeText(value, maxLen = 4000) {
  return String(value || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function parseCoordinate(value, { min, max, label }) {
  if (value == null || value === '') {
    return { error: `${label} is required.` };
  }
  const num = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) {
    return { error: `${label} must be a number.` };
  }
  if (num < min || num > max) {
    return { error: `${label} must be between ${min} and ${max}.` };
  }
  return { value: num };
}

function validateLatLng(lat, lng) {
  const latResult = parseCoordinate(lat, { min: -90, max: 90, label: 'latitude' });
  if (latResult.error) return { error: latResult.error };
  const lngResult = parseCoordinate(lng, { min: -180, max: 180, label: 'longitude' });
  if (lngResult.error) return { error: lngResult.error };
  return { latitude: latResult.value, longitude: lngResult.value };
}

function absolutizeUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
  const origin = apiOrigin();
  if (raw.startsWith('/') && origin) return `${origin}${raw}`;
  return raw;
}

function workPublicHref(artistSlug, work) {
  if (!artistSlug) return null;
  const origin = apiOrigin();
  if (!origin) return null;
  const ref = work.external_id || `id-${work.id}`;
  return `${origin}/artists/${encodeURIComponent(artistSlug)}#card-${encodeURIComponent(ref)}`;
}

/**
 * Deterministic spiral offsets for pins that share the same rounded coordinate.
 * Keeps each work as its own marker (no merged cluster counts).
 */
function applyOverlapOffsets(items, { decimals = 5, stepMeters = 28 } = {}) {
  const groups = new Map();
  for (const item of items) {
    const key = `${Number(item.latitude).toFixed(decimals)},${Number(item.longitude).toFixed(decimals)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const result = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.id - b.id);
    if (group.length === 1) {
      result.push({ ...group[0], display_latitude: group[0].latitude, display_longitude: group[0].longitude });
      continue;
    }
    group.forEach((item, index) => {
      // Spiral: angle grows with index; radius grows slowly.
      const angle = index * 2.399963; // golden angle (radians)
      const ring = 1 + Math.floor(index / 6);
      const meters = stepMeters * ring;
      const latRad = (item.latitude * Math.PI) / 180;
      const dLat = (meters * Math.cos(angle)) / 111320;
      const dLng = (meters * Math.sin(angle)) / (111320 * Math.max(Math.cos(latRad), 0.2));
      result.push({
        ...item,
        display_latitude: item.latitude + dLat,
        display_longitude: item.longitude + dLng,
      });
    });
  }
  return result.sort((a, b) => a.id - b.id);
}

function formatPublicPin(row) {
  const title = sanitizeText(row.work_name || 'Untitled', 200) || 'Untitled';
  const placeName =
    sanitizeText(row.place_name || '', 200) ||
    [row.work_city, row.work_country].filter(Boolean).join(', ') ||
    null;
  return {
    id: row.id,
    work_id: row.work_id,
    place_name: placeName,
    address: row.address ? sanitizeText(row.address, 500) : null,
    latitude: row.latitude,
    longitude: row.longitude,
    title,
    artist_name: sanitizeText(row.artist_name, 200),
    artist_slug: row.artist_slug || null,
    image: absolutizeUrl(row.photo_url),
    href: workPublicHref(row.artist_slug, {
      id: row.work_id,
      external_id: row.work_external_id,
    }),
    note: row.note ? sanitizeText(row.note, 500) : null,
    city: row.work_city || null,
    country: row.work_country || null,
    updated_at: row.updated_at,
  };
}

function formatAdminPin(row) {
  return {
    id: row.id,
    work_id: row.work_id,
    place_name: row.place_name || null,
    address: row.address || null,
    latitude: row.latitude,
    longitude: row.longitude,
    status: row.status,
    note: row.note || null,
    title: row.work_name || 'Untitled',
    artist_name: row.artist_name,
    artist_slug: row.artist_slug,
    external_id: row.work_external_id || null,
    image: row.photo_url || null,
    city: row.work_city || null,
    country: row.work_country || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

module.exports = {
  PUBLIC_CACHE,
  PIN_STATUSES,
  // Back-compat aliases used by older imports during transition.
  LOCATION_STATUSES: PIN_STATUSES,
  siteOrigin,
  apiOrigin,
  setPublicCache,
  sanitizeText,
  validateLatLng,
  absolutizeUrl,
  workPublicHref,
  applyOverlapOffsets,
  formatPublicPin,
  formatAdminPin,
};
