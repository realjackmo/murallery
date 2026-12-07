'use strict';

const express = require('express');
const { requireAdmin } = require('../middleware/requireAuth');

const SITE_URL = (process.env.SITE_URL || 'https://murallery.com').replace(/\/$/, '');
const PIN_SVG = `<svg viewBox="0 0 100 114" aria-hidden="true"><path d="M50 6C29 6 14 21 14 41c0 24 36 55 36 55s36-31 36-55C86 21 71 6 50 6Z" fill="#FF8EC2"/><path d="M34 54V30l16 15 16-15v24" fill="none" stroke="#16161A" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const WORK_STATUS_LABEL = {
  Removed: 'Gone',
  Temporary: 'Temporary',
  Check: 'Not recently checked',
};

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  const word = parts[0] || '?';
  return word.slice(0, 2).toUpperCase();
}

function artistCountries(artist) {
  const set = new Set();
  if (artist.origin_country) set.add(String(artist.origin_country).trim());
  String(artist.based_countries || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((c) => set.add(c));
  return [...set];
}

function viaLabel(sourceUrl, sourceName) {
  if (sourceName) return sourceName;
  const url = String(sourceUrl || '');
  if (/commons\.wikimedia\.org/i.test(url)) return 'Wikimedia Commons';
  if (/flickr\.com/i.test(url)) return 'Flickr';
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host || null;
  } catch {
    return null;
  }
}

function sourceDisplayName(sourceUrl) {
  const url = String(sourceUrl || '');
  if (/wikipedia\.org/i.test(url)) return 'Wikipedia';
  if (/streetartcities\.com/i.test(url)) return 'Street Art Cities';
  if (/flickr\.com/i.test(url)) return 'Flickr';
  if (/artnet\.com/i.test(url)) return 'Artnet';
  if (/urban-nation\.com/i.test(url)) return 'Urban Nation';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

function formatCoord(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '';
  return num.toFixed(4).replace(/\.?0+$/, (m) => (m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m));
}

function formatCoordsPair(lat, lng) {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const fmt = (n) => {
    const fixed = n.toFixed(4);
    // Keep up to 4 decimals; strip only trailing zeros after the 4th isn't needed — instructions say 4 decimals
    return Number(fixed).toString().includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') || fixed : fixed;
  };
  // Prefer consistent 4-decimal display as in the preview when values have that precision
  const latS = a.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  const lngS = b.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  return `${latS}, ${lngS}`;
}

function isExactPrecision(precision) {
  return String(precision || '').trim().toLowerCase().startsWith('exact');
}

function instagramHref(value) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://instagram.com/${String(value).replace(/^@/, '')}`;
}

function instagramHandle(value) {
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) {
    try {
      const path = new URL(value).pathname.replace(/\/+$/, '');
      const handle = path.split('/').filter(Boolean).pop() || '';
      return handle ? `@${handle}` : value;
    } catch {
      return value;
    }
  }
  return value.startsWith('@') ? value : `@${value}`;
}

function websiteHref(value) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

function websiteLabel(value) {
  if (!value) return '';
  try {
    const href = websiteHref(value);
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return String(value).replace(/^https?:\/\//, '').replace(/\/$/, '');
  }
}

function photoCreditCaption(credit, sourceUrl, sourceName) {
  if (!credit) return '';
  const via = viaLabel(sourceUrl, sourceName);
  const linked = sourceUrl
    ? `<a href="${escapeHtml(sourceUrl)}" rel="noopener">${escapeHtml(credit)}</a>`
    : escapeHtml(credit);
  return via
    ? `Photo: ${linked} · via ${escapeHtml(via)}`
    : `Photo: ${linked}`;
}

function renderCarousel(photos, label) {
  if (!photos || !photos.length) {
    return `<div class="media-empty">${PIN_SVG}<span>No photo yet</span></div>`;
  }
  const multi = photos.length >= 2;
  const slides = photos
    .map((photo, idx) => {
      const alt = photo.alt || `${label}, photo ${idx + 1}`;
      const caption = photoCreditCaption(photo.credit, photo.source_url, photo.source_name);
      return `<figure class="carousel-slide" aria-roledescription="slide" aria-label="${idx + 1} of ${photos.length}">
      <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(alt)}" loading="lazy">
      ${caption ? `<figcaption>${caption}</figcaption>` : ''}
    </figure>`;
    })
    .join('');
  const controls = multi
    ? `<button class="carousel-btn prev" type="button" aria-label="Previous photo" hidden>‹</button>
  <button class="carousel-btn next" type="button" aria-label="Next photo" hidden>›</button>
  <div class="carousel-dots" hidden></div>
  <span class="carousel-count" hidden></span>`
    : '';
  return `<div class="carousel" data-carousel aria-roledescription="carousel" aria-label="Photos of ${escapeHtml(label)}">
  <div class="carousel-track" tabindex="0">${slides}</div>
  ${controls}
</div>`;
}

function coordsHtml(work) {
  if (work.lat == null || work.lng == null || work.lat === '' || work.lng === '') {
    return `<span class="no-pin">No map pin yet</span>`;
  }
  const pair = formatCoordsPair(work.lat, work.lng);
  const approx = isExactPrecision(work.coords_precision)
    ? ''
    : `<span class="approx">approx.</span>`;
  return `<span class="coords">${escapeHtml(pair)}${approx}</span>`;
}

function mapsUrl(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

function layout({ title, body, description, scripts, wrapClass, currentNav }) {
  const scriptTags = (scripts || [])
    .map((src) => `<script src="${escapeHtml(src)}" defer></script>`)
    .join('\n  ');
  const wrap = wrapClass || 'wrap';
  const artistsCurrent = currentNav === 'artists' ? ' aria-current="page"' : '';
  // Artists HTML is admin-only (requireAdmin on the router). Nav links the admin sections;
  // public murallery.com chrome stays Home + Blog only and does not link here.
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · Murallery Admin</title>
  <meta name="robots" content="noindex,nofollow">
  <meta name="description" content="${escapeHtml(description || 'Street artists and mural works on Murallery.')}">
  <meta name="theme-color" content="#FF8EC2">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Unbounded:wght@600;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/artists.css">
</head>
<body>
  <header class="site-header">
    <div class="${wrap}">
      <a class="brand" href="/admin" aria-label="Murallery admin">
        <svg viewBox="0 0 100 110" aria-hidden="true">
          <path d="M50 6C29 6 14 21 14 41c0 24 36 55 36 55s36-31 36-55C86 21 71 6 50 6Z" fill="#16161A"/>
          <path d="M34 54V30l16 15 16-15v24" fill="none" stroke="#FF8EC2" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Murallery</span>
      </a>
      <nav class="admin-nav" aria-label="Admin">
        <a href="/admin/waitlist">Waiting list</a>
        <a href="/admin/blog">Blog</a>
        <a href="/artists"${artistsCurrent}>Artists</a>
      </nav>
      <div class="header-meta">
        <a class="admin-manage-link" href="/admin/artists">Manage</a>
        <button type="button" id="logout-btn">Log out</button>
      </div>
    </div>
  </header>
  <main class="artists-main">
    <div class="${wrap}">
      ${body}
    </div>
  </main>
  ${scriptTags}
  <script src="/js/admin-shell.js" defer></script>
</body>
</html>`;
}

function matchesFilters(artist, q, country, status) {
  if (status && artist.status !== status) return false;
  if (country) {
    const countries = artistCountries(artist);
    if (!countries.includes(country)) return false;
  }
  if (q) {
    const hay = [
      artist.name,
      artist.origin,
      artist.based_in,
      artist.origin_country,
      artist.based_countries,
      ...(artistCountries(artist)),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.every((t) => hay.includes(t))) return false;
  }
  return true;
}

function createPublicArtistsRouter(db) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/', (req, res) => {
    const q = String(req.query.q || '').trim();
    const country = String(req.query.country || '').trim();
    const status = String(req.query.status || '').trim();
    const SORTS = {
      'name-az': (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
      'name-za': (a, b) => b.name.localeCompare(a.name, 'en', { sensitivity: 'base' }),
      'works-desc': (a, b) => (b.works_count - a.works_count) || a.name.localeCompare(b.name),
      'works-asc': (a, b) => (a.works_count - b.works_count) || a.name.localeCompare(b.name),
      'from-az': (a, b) =>
        (!a.origin_country) - (!b.origin_country) ||
        String(a.origin_country || '').localeCompare(String(b.origin_country || '')) ||
        a.name.localeCompare(b.name),
    };
    const sort = SORTS[String(req.query.sort || '')] ? String(req.query.sort) : 'name-az';

    const artists = db
      .prepare(
        `SELECT a.id, a.slug, a.name, a.picture_url, a.origin, a.based_in, a.status,
                a.origin_country, a.based_countries,
                (SELECT COUNT(*) FROM works w WHERE w.artist_id = a.id) AS works_count,
                (SELECT wp.url FROM works w
                   JOIN work_photos wp ON wp.work_id = w.id
                  WHERE w.artist_id = a.id
                  ORDER BY w.id ASC, wp.sort_order ASC, wp.id ASC
                  LIMIT 1) AS first_work_photo
         FROM artists a
         ORDER BY a.name COLLATE NOCASE ASC, a.id ASC`
      )
      .all();

    artists.sort(SORTS[sort]);
    const total = artists.length;
    const sortOptions = [
      ['name-az', 'Name A–Z'],
      ['name-za', 'Name Z–A'],
      ['works-desc', 'Most works'],
      ['works-asc', 'Fewest works'],
      ['from-az', 'Country A–Z'],
    ]
      .map(([v, label]) => `<option value="${v}"${sort === v ? ' selected' : ''}>${label}</option>`)
      .join('');

    // Country counts: origin_country OR based_countries
    const countryCounts = new Map();
    const statusCounts = { Active: 0, Deceased: 0, Retired: 0 };
    for (const artist of artists) {
      if (statusCounts[artist.status] != null) statusCounts[artist.status] += 1;
      for (const c of artistCountries(artist)) {
        countryCounts.set(c, (countryCounts.get(c) || 0) + 1);
      }
    }
    const countryOptions = [...countryCounts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(
        ([name, n]) =>
          `<option value="${escapeHtml(name)}"${country === name ? ' selected' : ''}>${escapeHtml(name)} (${n})</option>`
      )
      .join('');

    const statusOptions = ['Active', 'Deceased', 'Retired']
      .map(
        (s) =>
          `<option value="${s}"${status === s ? ' selected' : ''}>${s} (${statusCounts[s] || 0})</option>`
      )
      .join('');

    let visible = 0;
    const rows = artists
      .map((artist) => {
        const hit = matchesFilters(artist, q, country, status);
        if (hit) visible += 1;
        const countries = artistCountries(artist);
        const worksCount = Number(artist.works_count) || 0;
        const thumbUrl = artist.picture_url || artist.first_work_photo;
        const thumb = thumbUrl
          ? `<img src="${escapeHtml(thumbUrl)}" alt="" loading="lazy">`
          : `<span class="thumb-empty" aria-hidden="true">${escapeHtml(initials(artist.name))}</span>`;
        const from = artist.origin_country || '';
        const based = artist.based_in || '';
        const searchBits = [
          artist.name,
          artist.origin,
          artist.based_in,
          ...countries,
        ]
          .filter(Boolean)
          .join(' ');
        return `<tr class="artist-item"${hit ? '' : ' hidden'}
    data-href="/artists/${escapeHtml(artist.slug)}"
    data-countries="${escapeHtml(countries.join('|'))}"
    data-status="${escapeHtml(artist.status)}"
    data-name="${escapeHtml(artist.name)}"
    data-from="${escapeHtml(from)}"
    data-based="${escapeHtml(based)}"
    data-works="${worksCount}"
    data-search="${escapeHtml(searchBits)}">
  <td class="col-artist"><div class="cell-artist">${thumb}<a href="/artists/${escapeHtml(artist.slug)}">${escapeHtml(artist.name)}</a></div></td>
  <td class="col-from">${from ? escapeHtml(from) : '<span class="muted-cell">—</span>'}</td>
  <td class="col-based muted-cell">${based ? escapeHtml(based) : '—'}</td>
  <td class="col-status"><span class="status-tag" data-status="${escapeHtml(artist.status)}">${escapeHtml(artist.status)}</span></td>
  <td class="col-works num" data-unit="${worksCount === 1 ? 'work' : 'works'}">${worksCount}</td>
</tr>`;
      })
      .join('');

    const filtered = Boolean(q || country || status);
    const customised = filtered || sort !== 'name-az';
    const countLabel = filtered ? `${visible} of ${total} artists` : `${total} artists`;

    const body = `
<nav class="list-crumbs" aria-label="Breadcrumb"><ol class="breadcrumb">
  <li><a href="/admin">Admin</a></li>
  <li><span aria-current="page">Artists</span></li>
</ol></nav>
<div class="list-hero">
  <h1>Artists</h1>
  <p>Street artists and the walls they've painted, from Bushwick to Tbilisi.</p>
</div>
<form class="filters" id="artist-filters" method="get" action="/artists" role="search">
  <div class="filter-row">
    <div class="m-search">
      <label for="artist-search" class="m-visually-hidden">Search artists</label>
      <svg class="m-search__icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.5"/>
        <line x1="15.5" y1="15.5" x2="21" y2="21" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
      </svg>
      <input id="artist-search" name="q" type="search" autocomplete="off" spellcheck="false"
             placeholder="Search artist, city, country" value="${escapeHtml(q)}">
      <button type="button" class="m-search__clear" aria-label="Clear search" ${q ? '' : 'hidden'}>×</button>
      <kbd class="m-search__hint" aria-hidden="true">/</kbd>
    </div>
    <div class="filter-group">
      <label class="filter-label" for="filter-sort">Sort</label>
      <span class="select-wrap">
        <select id="filter-sort" name="sort">
          ${sortOptions}
        </select>
      </span>
    </div>
    <div class="filter-group">
      <label class="filter-label" for="filter-country">Country</label>
      <span class="select-wrap">
        <select id="filter-country" name="country">
          <option value="">All countries (${total})</option>
          ${countryOptions}
        </select>
      </span>
    </div>
    <div class="filter-group">
      <label class="filter-label" for="filter-status">Status</label>
      <span class="select-wrap">
        <select id="filter-status" name="status">
          <option value="">All statuses (${total})</option>
          ${statusOptions}
        </select>
      </span>
    </div>
    <button class="filter-apply" type="submit">Apply</button>
  </div>
</form>
<div class="table-panel">
  <div class="results-bar">
    <span id="artist-count" aria-live="polite">${escapeHtml(countLabel)}</span>
    <button type="button" class="clear-filters" id="clear-filters"${customised ? '' : ' hidden'}>Reset</button>
  </div>
  <table class="artists-table">
    <thead><tr>
      <th data-col="name" aria-sort="${sort === 'name-az' ? 'ascending' : sort === 'name-za' ? 'descending' : 'none'}"><button type="button">Artist</button></th>
      <th data-col="from" aria-sort="${sort === 'from-az' ? 'ascending' : 'none'}"><button type="button">From</button></th>
      <th class="col-based" data-col="based" aria-sort="none"><button type="button">Based in</button></th>
      <th data-col="status" aria-sort="none"><button type="button">Status</button></th>
      <th class="num" data-col="works" aria-sort="${sort === 'works-desc' ? 'descending' : sort === 'works-asc' ? 'ascending' : 'none'}"><button type="button">Works</button></th>
    </tr></thead>
    <tbody>${rows || ''}</tbody>
  </table>
  <p class="no-results" id="no-results"${visible ? ' hidden' : ''}>No artists match these filters. Try another country or clear the search.</p>
</div>`;

    res.type('html').send(
      layout({
        title: 'Artists',
        description: 'Murallery artists and mural works.',
        body,
        wrapClass: 'wrap wrap-wide',
        currentNav: 'artists',
        scripts: total ? ['/js/artists-filters.js'] : [],
      })
    );
  });

  router.get('/:slug', (req, res) => {
    const artist = db
      .prepare(
        `SELECT id, slug, name, picture_url, picture_credit, picture_source_url,
                origin, based_in, origin_country, based_countries, status, short_bio,
                instagram, website
         FROM artists WHERE slug = ?`
      )
      .get(String(req.params.slug || '').toLowerCase());

    if (!artist) {
      return res.status(404).type('html').send(
        layout({
          title: 'Not found',
          body: `<div class="list-hero"><h1>Artist not found</h1><p><a href="/artists">Back to artists</a></p></div>`,
        })
      );
    }

    const works = db
      .prepare(
        `SELECT id, external_id, name, year, type, country, city, address,
                lat, lng, coords_precision, status, about, source_url
         FROM works
         WHERE artist_id = ?
         ORDER BY country COLLATE NOCASE ASC,
                  city COLLATE NOCASE ASC,
                  year COLLATE NOCASE ASC,
                  id ASC`
      )
      .all(artist.id);

    const photosByWork = new Map();
    if (works.length) {
      const ids = works.map((w) => w.id);
      const placeholders = ids.map(() => '?').join(',');
      const photos = db
        .prepare(
          `SELECT id, work_id, url, credit, source_url, source_name, alt, sort_order
           FROM work_photos
           WHERE work_id IN (${placeholders})
           ORDER BY sort_order ASC, id ASC`
        )
        .all(...ids);
      for (const photo of photos) {
        if (!photosByWork.has(photo.work_id)) photosByWork.set(photo.work_id, []);
        photosByWork.get(photo.work_id).push(photo);
      }
    }

    const isAdmin =
      req.isAuthenticated &&
      req.isAuthenticated() &&
      req.user &&
      req.user.role === 'admin';

    const editLink = isAdmin
      ? `<a class="edit-link" href="/admin/artists?artist=${artist.id}">Edit artist</a>`
      : '';

    let photoHtml;
    if (artist.picture_url) {
      const caption = photoCreditCaption(
        artist.picture_credit,
        artist.picture_source_url,
        viaLabel(artist.picture_source_url)
      );
      photoHtml = `<figure class="photo"><img src="${escapeHtml(artist.picture_url)}" alt="${escapeHtml(artist.name)}" loading="eager">${
        caption ? `<figcaption>${caption}</figcaption>` : ''
      }</figure>`;
    } else {
      photoHtml = `<figure class="photo"><div class="photo-empty">${PIN_SVG}<span>No photo yet</span></div></figure>`;
    }

    const factBits = [];
    if (artist.origin) {
      factBits.push(`<dt>Origin</dt><dd>${escapeHtml(artist.origin)}</dd>`);
    }
    if (artist.based_in) {
      factBits.push(`<dt>Based in</dt><dd>${escapeHtml(artist.based_in)}</dd>`);
    }
    factBits.push(
      `<dt>Status</dt><dd><span class="status-pill" data-status="${escapeHtml(artist.status)}">${escapeHtml(artist.status)}</span></dd>`
    );

    const linkItems = [];
    if (artist.instagram) {
      const href = instagramHref(artist.instagram);
      linkItems.push(
        `<li><a href="${escapeHtml(href)}" rel="noopener noreferrer"><span class="label">Instagram</span>${escapeHtml(instagramHandle(artist.instagram))}</a></li>`
      );
    }
    if (artist.website) {
      const href = websiteHref(artist.website);
      linkItems.push(
        `<li><a href="${escapeHtml(href)}" rel="noopener noreferrer"><span class="label">Website</span>${escapeHtml(websiteLabel(artist.website))}</a></li>`
      );
    }

    const bio = artist.short_bio
      ? `<div class="bio"><p>${escapeHtml(artist.short_bio)}</p></div>`
      : '';

    const workCards = [];
    const dialogs = [];

    for (const work of works) {
      const ref = work.external_id || `id-${work.id}`;
      const title = work.name || 'Untitled';
      const titleHtml = work.name
        ? escapeHtml(work.name)
        : `<span class="untitled">Untitled</span>`;
      const photos = photosByWork.get(work.id) || [];
      const metaParts = [work.year, work.type].filter(Boolean);
      const meta = metaParts.length
        ? `<p class="work-meta">${escapeHtml(metaParts.join(' · '))}</p>`
        : '';
      const badgeLabel = WORK_STATUS_LABEL[work.status];
      const badge = badgeLabel
        ? `<span class="work-badge" data-status="${escapeHtml(work.status)}">${escapeHtml(badgeLabel)}</span>`
        : '';

      const placeCity = [work.city, work.country].filter(Boolean).join(', ');
      const place = `<p class="work-place"><span class="city">${escapeHtml(placeCity)}</span>${
        work.address ? `<span class="address">${escapeHtml(work.address)}</span>` : ''
      }${coordsHtml(work)}</p>`;

      const hasCoords = work.lat != null && work.lng != null;
      const readHref = work.source_url || `#card-${ref}`;
      const actions = `<p class="work-actions"><a class="read-more" href="${escapeHtml(readHref)}" data-dialog="work-${escapeHtml(ref)}" aria-haspopup="dialog">Read about this</a>${
        hasCoords
          ? `<a href="${escapeHtml(mapsUrl(work.lat, work.lng))}" rel="noopener" target="_blank">Google Maps ↗</a>`
          : ''
      }</p>`;

      const latAttr = hasCoords ? ` data-lat="${escapeHtml(work.lat)}" data-lng="${escapeHtml(work.lng)}"` : '';

      workCards.push(`<li class="work" id="card-${escapeHtml(ref)}"${latAttr}>
  <div class="work-media">${renderCarousel(photos, title)}</div>
  <div class="work-info">
    <div class="work-top"><div><h3 class="work-title">${titleHtml}</h3>${meta}</div>${badge}</div>
    ${place}
    ${actions}
  </div>
</li>`);

      const dialogFacts = [
        `<dt>Location</dt><dd>${escapeHtml(placeCity)}</dd>`,
        work.address ? `<dt>Address</dt><dd>${escapeHtml(work.address)}</dd>` : '',
        `<dt>Coordinates</dt><dd>${coordsHtml(work)}</dd>`,
        badgeLabel ? `<dt>Status</dt><dd>${escapeHtml(badgeLabel)}</dd>` : '',
      ]
        .filter(Boolean)
        .join('');

      const about = work.about
        ? `<p class="dialog-about">${escapeHtml(work.about)}</p>`
        : '';

      const dialogLinks = [];
      if (work.source_url) {
        dialogLinks.push(
          `<a href="${escapeHtml(work.source_url)}" target="_blank" rel="noopener">Read more on ${escapeHtml(sourceDisplayName(work.source_url))} ↗</a>`
        );
      }
      if (hasCoords) {
        dialogLinks.push(
          `<a href="${escapeHtml(mapsUrl(work.lat, work.lng))}" target="_blank" rel="noopener">Open in Google Maps ↗</a>`
        );
      }

      dialogs.push(`<dialog class="work-dialog" id="work-${escapeHtml(ref)}" aria-labelledby="work-${escapeHtml(ref)}-title">
  <button class="dialog-close" type="button" aria-label="Close">×</button>
  ${renderCarousel(photos, title)}
  <div class="dialog-body">
    <p class="dialog-kicker">${escapeHtml(artist.name)}</p>
    <h2 id="work-${escapeHtml(ref)}-title">${escapeHtml(title)}</h2>
    ${meta}
    <dl class="dialog-facts">${dialogFacts}</dl>
    ${about}
    ${dialogLinks.length ? `<div class="dialog-links">${dialogLinks.join('')}</div>` : ''}
  </div>
</dialog>`);
    }

    const worksCount = works.length;
    const worksSection = `
<section class="works-section" aria-labelledby="works-h">
  <div class="works-head"><h2 id="works-h">Works</h2><span class="count">${worksCount} work${worksCount === 1 ? '' : 's'}</span></div>
  ${
    worksCount
      ? `<ul class="works-list">${workCards.join('')}</ul>${dialogs.join('')}`
      : `<p class="works-empty">No works mapped yet.</p>`
  }
</section>`;

    const body = `
<div class="crumb-row">
  <nav aria-label="Breadcrumb"><ol class="breadcrumb">
    <li><a href="/admin">Admin</a></li>
    <li><a href="/artists">Artists</a></li>
    <li><span aria-current="page">${escapeHtml(artist.name)}</span></li>
  </ol></nav>
  ${editLink}
</div>
<article class="artist-page">
  <div class="artist-card-full">
    <div class="profile">
      <h1>${escapeHtml(artist.name)}</h1>
      ${photoHtml}
      <dl class="facts">${factBits.join('')}</dl>
      ${linkItems.length ? `<ul class="profile-links">${linkItems.join('')}</ul>` : ''}
      ${bio}
    </div>
  </div>
  ${worksSection}
</article>`;

    const scripts = ['/js/work-carousel.js', '/js/work-dialog.js'];

    res.type('html').send(
      layout({
        title: artist.name,
        description: artist.short_bio || `${artist.name} on Murallery`,
        body,
        currentNav: 'artists',
        scripts,
      })
    );
  });

  return router;
}

module.exports = { createPublicArtistsRouter, SITE_URL };
