'use strict';

const express = require('express');

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layout({ title, body, description, scripts }) {
  const scriptTags = (scripts || [])
    .map((src) => `<script src="${escapeHtml(src)}" defer></script>`)
    .join('\n  ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · Murallery</title>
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
    <div class="wrap">
      <a class="brand" href="/artists" aria-label="Murallery artists">
        <svg viewBox="0 0 100 110" aria-hidden="true">
          <path d="M50 6C29 6 14 21 14 41c0 24 36 55 36 55s36-31 36-55C86 21 71 6 50 6Z" fill="#16161A"/>
          <path d="M34 54V30l16 15 16-15v24" fill="none" stroke="#FF8EC2" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Murallery</span>
      </a>
      <nav class="nav" aria-label="Artists">
        <a href="/artists">Artists</a>
      </nav>
    </div>
  </header>
  <main class="artists-main">
    <div class="wrap">
      ${body}
    </div>
  </main>
  ${scriptTags}
</body>
</html>`;
}

function createPublicArtistsRouter(db) {
  const router = express.Router();

  router.get('/', (_req, res) => {
    const artists = db
      .prepare(
        `SELECT id, slug, name, picture_url, origin, based_in, status,
                (SELECT COUNT(*) FROM works w WHERE w.artist_id = artists.id) AS works_count
         FROM artists
         ORDER BY name COLLATE NOCASE ASC, id ASC`
      )
      .all();

    const list = artists.length
      ? `<ul class="artist-list" id="artists-list">${artists
          .map((artist) => {
            const meta = [artist.origin, artist.based_in].filter(Boolean).join(' · ');
            const pic = artist.picture_url
              ? `<img class="thumb" src="${escapeHtml(artist.picture_url)}" alt="" loading="lazy">`
              : `<div class="thumb thumb-empty" aria-hidden="true"></div>`;
            return `<li class="artist-card" data-artist-name="${escapeHtml(artist.name)}">
              <a class="artist-row" href="/artists/${escapeHtml(artist.slug)}">
                ${pic}
                <span class="artist-copy">
                  <span class="artist-name">${escapeHtml(artist.name)}</span>
                  <span class="artist-meta">${escapeHtml(meta || artist.status)}${
                    meta ? ` · ${escapeHtml(artist.status)}` : ''
                  }</span>
                  <span class="artist-meta">${Number(artist.works_count) || 0} work${
                    Number(artist.works_count) === 1 ? '' : 's'
                  }</span>
                </span>
              </a>
            </li>`;
          })
          .join('')}</ul>
         <p class="m-search__empty" hidden>No artists match “<span></span>”. Try a city or country instead.</p>`
      : `<p class="empty">No artists yet.</p>`;

    const search = artists.length
      ? `<div class="m-search" role="search">
          <label for="artist-search" class="m-visually-hidden">Search artists</label>
          <svg class="m-search__icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.5"/>
            <line x1="15.5" y1="15.5" x2="21" y2="21" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
          </svg>
          <input id="artist-search" type="search" autocomplete="off" spellcheck="false"
                 placeholder="Search by artist, city or country"
                 aria-describedby="artist-search-count">
          <button type="button" class="m-search__clear" aria-label="Clear search" hidden>×</button>
          <kbd class="m-search__hint" aria-hidden="true">/</kbd>
        </div>
        <p id="artist-search-count" class="m-search__count" aria-live="polite"></p>`
      : '';

    const body = `
      <div class="page-hero">
        <h1>Artists</h1>
        <p>Street artists and mural works. Coordinates are ready for map pins later.</p>
      </div>
      ${search}
      ${list}`;

    res.type('html').send(
      layout({
        title: 'Artists',
        description: 'Murallery artists and mural works.',
        body,
        scripts: artists.length ? ['/js/artists-search.js'] : [],
      })
    );
  });

  router.get('/:slug', (req, res) => {
    const artist = db
      .prepare(
        `SELECT id, slug, name, picture_url, origin, based_in, status, short_bio,
                instagram, website
         FROM artists WHERE slug = ?`
      )
      .get(String(req.params.slug || '').toLowerCase());

    if (!artist) {
      return res.status(404).type('html').send(
        layout({
          title: 'Not found',
          body: `<div class="page-hero"><h1>Artist not found</h1><p><a href="/artists">Back to artists</a></p></div>`,
        })
      );
    }

    const works = db
      .prepare(
        `SELECT id, name, country, city, lat, lng
         FROM works WHERE artist_id = ? ORDER BY id ASC`
      )
      .all(artist.id);

    const picture = artist.picture_url
      ? `<img class="portrait" src="${escapeHtml(artist.picture_url)}" alt="${escapeHtml(artist.name)}">`
      : '';

    const links = [];
    if (artist.instagram) {
      const href = artist.instagram.startsWith('http')
        ? artist.instagram
        : `https://instagram.com/${artist.instagram.replace(/^@/, '')}`;
      links.push(`<a href="${escapeHtml(href)}" rel="noopener noreferrer">Instagram</a>`);
    }
    if (artist.website) {
      const href = artist.website.startsWith('http')
        ? artist.website
        : `https://${artist.website}`;
      links.push(`<a href="${escapeHtml(href)}" rel="noopener noreferrer">Website</a>`);
    }

    const facts = [
      artist.origin ? `<dt>Origin</dt><dd>${escapeHtml(artist.origin)}</dd>` : '',
      artist.based_in ? `<dt>Based in</dt><dd>${escapeHtml(artist.based_in)}</dd>` : '',
      `<dt>Status</dt><dd>${escapeHtml(artist.status)}</dd>`,
    ]
      .filter(Boolean)
      .join('');

    const worksHtml = works.length
      ? `<ul class="works-list">${works
          .map((work) => {
            const title = work.name || `${work.city}, ${work.country}`;
            const place = [work.city, work.country].filter(Boolean).join(', ');
            return `<li class="work-item" data-lat="${escapeHtml(work.lat)}" data-lng="${escapeHtml(work.lng)}">
              <strong>${escapeHtml(title)}</strong>
              <span class="muted">${escapeHtml(place)}</span>
              <span class="coords muted">${escapeHtml(work.lat)}, ${escapeHtml(work.lng)}</span>
            </li>`;
          })
          .join('')}</ul>`
      : `<p class="empty">No works listed yet.</p>`;

    const body = `
      <p class="crumb"><a href="/artists">← Artists</a></p>
      <article class="artist-page">
        <div class="artist-head">
          ${picture}
          <div>
            <h1>${escapeHtml(artist.name)}</h1>
            ${artist.short_bio ? `<p class="bio">${escapeHtml(artist.short_bio)}</p>` : ''}
            <dl class="facts">${facts}</dl>
            ${links.length ? `<p class="links">${links.join(' · ')}</p>` : ''}
          </div>
        </div>
        <section class="works-section">
          <h2>Works</h2>
          <p class="lede">Locations include lat/lng for future map pins.</p>
          ${worksHtml}
        </section>
      </article>`;

    res.type('html').send(
      layout({
        title: artist.name,
        description: artist.short_bio || `${artist.name} on Murallery`,
        body,
      })
    );
  });

  return router;
}

module.exports = { createPublicArtistsRouter };
