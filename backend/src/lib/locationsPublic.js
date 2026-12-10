'use strict';

const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=30';
const LOCATION_STATUSES = new Set(['published', 'draft']);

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

function formatPublicArtwork(row) {
  const title = sanitizeText(row.work_name || 'Untitled', 200) || 'Untitled';
  const image = absolutizeUrl(row.photo_url);
  const href = workPublicHref(row.artist_slug, {
    id: row.work_id,
    external_id: row.work_external_id,
  });
  return {
    id: row.work_id,
    title,
    artist_name: sanitizeText(row.artist_name, 200),
    artist_slug: row.artist_slug || null,
    image,
    href,
    note: row.link_note ? sanitizeText(row.link_note, 500) : null,
    city: row.work_city || null,
    country: row.work_country || null,
  };
}

function formatPublicLocation(row, artworks) {
  return {
    id: row.id,
    slug: row.slug,
    name: sanitizeText(row.name, 200),
    description: sanitizeText(row.description || '', 4000),
    address: row.address ? sanitizeText(row.address, 500) : null,
    latitude: row.latitude,
    longitude: row.longitude,
    artworks: Array.isArray(artworks) ? artworks : [],
    updated_at: row.updated_at,
  };
}

function formatAdminLocation(row, artworks) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    address: row.address || null,
    latitude: row.latitude,
    longitude: row.longitude,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    artworks: Array.isArray(artworks) ? artworks : [],
  };
}

module.exports = {
  PUBLIC_CACHE,
  LOCATION_STATUSES,
  siteOrigin,
  apiOrigin,
  setPublicCache,
  sanitizeText,
  validateLatLng,
  formatPublicArtwork,
  formatPublicLocation,
  formatAdminLocation,
  absolutizeUrl,
  workPublicHref,
};
