# Murallery — coming soon

Static waitlist landing page for [murallery.com](https://murallery.com), served from this repo via **GitHub Pages**.

## Backend (auth + admin)

Node API and branded admin UI live in [`backend/`](./backend/). GitHub Pages cannot host it. **Today:** Deploy on **Render** free tier via repo-root [`render.yaml`](./render.yaml) (service `murallery-admin`, rootDir `backend`, `npm install` / `npm start`). See [`backend/README.md`](./backend/README.md) for env vars, Google OAuth, artists/works CSV format, and the Jack deploy checklist. Public artist pages: `{ADMIN_BASE}/artists`.

**SQLite on Render free is ephemeral** (`SQLITE_PATH=/tmp/murallery.sqlite`) — data may reset on redeploy/restart.

**Vercel + Supabase (prep, not cut over):** repo-root [`vercel.json`](./vercel.json) + [`api/index.js`](./api/index.js) serve the same Express app; set `DATABASE_URL` (and optional Supabase Storage env) only on the Vercel project. Leave those unset on Render so production Pages→Render stays unchanged until DNS cutover. SQL migrations live in [`supabase/migrations/`](./supabase/migrations/). Data copy: `npm run migrate:postgres` in `backend/`.

```bash
cd backend
cp .env.example .env   # fill SESSION_SECRET, ADMIN_*, optional Google keys
npm install
npm run dev
```

## Edit copy

Landing page copy, layout, and styles live in `index.html` (inline `<style>` + `<script>`). Update the hero, “what it is” cards, or footer there.

## Blog

Public Blog on GitHub Pages is **API-driven** from the Render backend (no redeploy needed when you publish, unpublish, or delete in admin):

| Surface | URL | Source |
| --- | --- | --- |
| Index | https://murallery.com/blog/ | `GET /api/blog/public` → cards (same design/intro; date on the card) |
| Post | https://murallery.com/blog/post/?slug=… | `GET /api/blog/public/:slug` (404 JSON → friendly not-found + `noindex`) |
| Legacy Kobra path | `/blog/eduardo-kobra/` | thin redirect to `/blog/post/?slug=eduardo-kobra` |
| Images | `/blog/eduardo-kobra/images/` | still on Pages (seeded HTML rewrites assets to these URLs) |

Client helpers: `js/blog-api.js` (fetch + one cold-start retry), `js/blog-index.js`, `js/blog-post.js`, `js/blog-render.js` (markdown + HTML sanitize). Override the API origin locally with `window.MURALLERY_API_BASE = "http://localhost:3000"`.

### Publishing workflow (admin)

1. Open https://murallery.com/admin/ → Blog on Render.
2. Create/edit the post (markdown or HTML body). Check **Published** to go live.
3. Within about a minute (short `Cache-Control` on the public API), the index card and `/blog/post/?slug=…` update — no Pages rebuild.

Unpublish or delete in admin and the index drops the card; the post URL shows not-found.

### SEO / sitemap

- Static `sitemap.xml` lists home, `/blog/`, and privacy only.
- Published post URLs come from Render: `https://murallery-j0sv.onrender.com/sitemap-blog.xml` (also `/api/blog/sitemap.xml`). `robots.txt` references both sitemaps so Search Console sees only published posts without committing HTML.
- Post titles / description / OG / JSON-LD are set client-side after a successful fetch.

### Seed HTML (optional)

Boot-time seed reads `backend/seed/blog/<slug>/index.html` (not Pages). Underscore folders (e.g. `_welcome`) are skipped; `noindex` posts seed as **unpublished**. Wikimedia photos for Kobra stay under `blog/eduardo-kobra/images/`.

```bash
node scripts/build-blog-index.mjs --check  # verifies dynamic blog markers (no static card rebuild)
```

Public headers show **Blog** and **Map** (brand/logo links home; no Home, Artists, or Login); Artists stay reachable via admin / direct URL.

### Map

| Surface | URL | Source |
| --- | --- | --- |
| Public map | https://murallery.com/map/ | `GET /api/map/pins/public` (alias `/api/locations/public`) → one Leaflet marker per artwork |
| Admin | `{ADMIN_BASE}/admin/map` | Per-work pins: pick artwork, lat/lng + map click/drag, optional Nominatim |

Each published pin is exactly one artwork. Overlapping coordinates get a small deterministic display offset so markers stay separate. Seed inserts sample pins only when that work has no pin yet (never re-publishes admin drafts). Override the API origin locally with `window.MURALLERY_API_BASE = "http://localhost:3000"`.

## Admin (static Pages placeholder)

Static placeholder only (no header/nav links on the public site):

- `admin/index.html` → https://murallery.com/admin/
- `admin/config.js` sets `window.ADMIN_BASE` to the live Render URL (`https://murallery-j0sv.onrender.com`); the page redirects to `{ADMIN_BASE}/login`
- Override or clear `ADMIN_BASE` for local-only work (fallback `http://localhost:3000/login`)

The Express app itself lives under `backend/` (Render), not Pages.

## Waitlist signup

The homepage form dual-posts on submit:

1. **Formspree** — same UX as before (`https://formspree.io/f/mjywnowo`, form `action`)
2. **Backend Email list** — JSON `POST` to `https://murallery-j0sv.onrender.com/api/waitlist` (`source=api` in admin). Optional `utm` object (`utm_source`, `utm_medium`, `utm_campaign`, `referrer`) is stored when present. Admin can export CSV (with `unsubscribe_url`) and visitors can opt out via `GET /unsubscribe?token=...` on the backend.

Both fire together. If either succeeds, the visitor still sees the success message; only a total failure shows the error. Duplicate clicks are ignored while a submit is in flight.

```html
<form id="waitlist" action="https://formspree.io/f/mjywnowo" method="POST">
```

Overrides for local testing:

- `window.MURALLERY_FORMSPREE_URL`
- `window.MURALLERY_WAITLIST_URL` (e.g. `http://localhost:3000/api/waitlist`)

## SEO, analytics & privacy (public site)

Public Pages assets (not the Render admin/API):

| File | Role |
| --- | --- |
| `js/site-config.js` | Single config: `GTM_CONTAINER_ID`, social URLs, consent/UTM keys |
| `js/gtm-boot.js` | Consent Mode v2 defaults + standard GTM head loader (`gtm.js`) |
| `js/site.js` | Cookie banner, consent updates, dataLayer events, UTM, footer social |
| `privacy.html` | Plain-language privacy & cookie policy |
| `sitemap.xml` | Static URLs (home, blog index, privacy); posts come from Render |
| `robots.txt` | Points at static sitemap + `sitemap-blog.xml` on Render; disallows `/admin` |
| `og.png` | Default 1200×630 share image |

**Google Tag Manager** container `GTM-M6NQDDNB` loads on every public page (head script + `<noscript>` iframe). Before the loader, Consent Mode v2 defaults `analytics_storage`, `ad_storage`, `ad_user_data`, and `ad_personalization` to **denied**. Accept (or a remembered Accept) calls `consent update` → **granted**. Decline keeps storage denied.

**GA4 belongs in GTM.** The standalone GA4/`gtag.js` loader stays disabled while `GTM_CONTAINER_ID` is set (avoids double-counting). Configure the GA4 tag inside the GTM container.

Cookie consent is remembered in `localStorage`. Waitlist submits push `waitlist_submit` / `waitlist_success` / `waitlist_error` to `dataLayer` when consented (for GTM triggers). Landing `utm_*` + referrer are stored in `sessionStorage` and sent as an optional `utm` object on the waitlist API JSON body (Formspree body unchanged).

Footer social links render only from non-empty entries in `SOCIAL_LINKS` inside `js/site-config.js` (empty by default — no placeholder URLs).

### What Jack must supply

1. **GTM** — container ID is already `GTM-M6NQDDNB` in `js/site-config.js`; publish a GA4 tag (and any other tags) inside that container.
2. **Google Search Console** DNS (or HTML) verification for `murallery.com`.
3. **Social profile URLs** — fill `SOCIAL_LINKS` in `js/site-config.js` when ready (Instagram, X, etc.).

## Brand assets

| File | Role |
| --- | --- |
| `favicon.svg` | Browser tab icon |
| `apple-touch-icon.png` | 180×180 home-screen icon |
| `og.png` | 1200×630 Open Graph / social share image |
| `CNAME` | Custom domain (`murallery.com`) |

## Deploy (GitHub Pages)

1. Push to `main`.
2. Repo → **Settings → Pages** → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. Set **Custom domain** to `murallery.com` (the `CNAME` file already contains that).
4. After DNS propagates, enable **Enforce HTTPS**.

## DNS at the registrar

Point the domain at GitHub Pages:

**A records** for `@`:

- `185.199.108.153`
- `185.199.109.153`
- `185.199.110.153`
- `185.199.111.153`

**AAAA records** for `@`:

- `2606:50c0:8000::153`
- `2606:50c0:8001::153`
- `2606:50c0:8002::153`
- `2606:50c0:8003::153`

**CNAME** for `www` → `realjackmo.github.io`

Remove any registrar parking or forwarding records for `@` and `www`.

## Local preview

Open `index.html` in a browser, or from this directory:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:8000`.

Quick checks:

```bash
node scripts/test-waitlist-form.mjs
node scripts/validate-seo.mjs
node scripts/build-blog-index.mjs --check
```
