# Murallery — coming soon

Static waitlist landing page and public site for [murallery.com](https://murallery.com), served from this repo on **Vercel**. The Express admin/API runs in the same Vercel project (`api/index.js` + `vercel.json`); durable data lives in **Supabase** (Postgres + optional Storage).

## Backend (auth + admin)

Node API and branded admin UI live in [`backend/`](./backend/). Production deploys via repo-root [`vercel.json`](./vercel.json) + [`api/index.js`](./api/index.js). Set `DATABASE_URL` (Supabase Postgres pooler) and optional Supabase Storage env on the Vercel project. SQL migrations live in [`supabase/migrations/`](./supabase/migrations/). Data copy from SQLite: `npm run migrate:postgres` in `backend/`. See [`backend/README.md`](./backend/README.md) for env vars, Google OAuth, and artists/works CSV format. Public artist pages: `/artists` (same origin).

```bash
cd backend
cp .env.example .env   # fill SESSION_SECRET, ADMIN_*, optional Google keys
npm install
npm run dev
```

## Edit copy

Landing page copy, layout, and styles live in `index.html` (inline `<style>` + `<script>`). Update the hero, “what it is” cards, or footer there.

## Blog

Public Blog is **API-driven** from the same-origin backend (no redeploy needed when you publish, unpublish, or delete in admin):

| Surface | URL | Source |
| --- | --- | --- |
| Index | https://murallery.com/blog/ | `GET /api/blog/public` → cards (same design/intro; date on the card) |
| Post | https://murallery.com/blog/post/?slug=… | `GET /api/blog/public/:slug` (404 JSON → friendly not-found + `noindex`) |
| Legacy Kobra path | `/blog/eduardo-kobra/` | thin redirect to `/blog/post/?slug=eduardo-kobra` |
| Images | `/blog/eduardo-kobra/images/` | static assets (seeded HTML rewrites assets to these URLs) |

Client helpers: `js/blog-api.js` (fetch + one retry), `js/blog-index.js`, `js/blog-post.js`, `js/blog-render.js` (markdown + HTML sanitize). Override the API origin locally with `window.MURALLERY_API_BASE = "http://localhost:3000"`.

### Publishing workflow (admin)

1. Open https://murallery.com/admin/ → Blog.
2. Create/edit the post (markdown or HTML body). Check **Published** to go live.
3. Within about a minute (short `Cache-Control` on the public API), the index card and `/blog/post/?slug=…` update — no static rebuild.

Unpublish or delete in admin and the index drops the card; the post URL shows not-found.

### SEO / sitemap

- Static `sitemap.xml` lists home, `/blog/`, `/map/`, and privacy only.
- Published post URLs come from `https://murallery.com/sitemap-blog.xml` (also `/api/blog/sitemap.xml`). `robots.txt` references both sitemaps so Search Console sees only published posts without committing HTML.
- Post titles / description / OG / JSON-LD are set client-side after a successful fetch.

### Seed HTML (optional)

Boot-time seed reads `backend/seed/blog/<slug>/index.html`. Underscore folders (e.g. `_welcome`) are skipped; `noindex` posts seed as **unpublished**. Wikimedia photos for Kobra stay under `blog/eduardo-kobra/images/`.

```bash
node scripts/build-blog-index.mjs --check  # verifies dynamic blog markers (no static card rebuild)
```

Public headers show **Blog** and **Map** (brand/logo links home; no Home, Artists, or Login); Artists stay reachable via admin / direct URL.

### Map

| Surface | URL | Source |
| --- | --- | --- |
| Public map | https://murallery.com/map/ | `GET /api/map/pins/public` (alias `/api/locations/public`) → one Leaflet marker per artwork |
| Admin | `/admin/map` | Per-work pins: pick artwork, lat/lng + map click/drag, optional Nominatim |

Each published pin is exactly one artwork. Overlapping coordinates get a small deterministic display offset so markers stay separate. Seed inserts sample pins only when that work has no pin yet (never re-publishes admin drafts). Override the API origin locally with `window.MURALLERY_API_BASE = "http://localhost:3000"`.

## Admin

- `admin/index.html` → https://murallery.com/admin/ (Vercel build moves this shim aside so Express owns `/admin`)
- `admin/config.js` sets `window.ADMIN_BASE` to `""` (same-origin); the page redirects to `/login`
- Override `ADMIN_BASE` for local-only work (e.g. `http://localhost:3000`)

The Express app itself lives under `backend/`, served through `api/index.js` on Vercel.

## Waitlist signup

Homepage form → same-origin `POST /api/waitlist`:

1. Client + server email validation (format, disposable/placeholder rejection, MX sanity)
2. On success, the form shows **Thank you — you're on the list.**
3. Row stored in `waitlist_emails` and visible under **Admin → Waiting list** with date
4. Thank-you email via Resend (`RESEND_API_KEY` + `MAIL_FROM`); skipped safely if the key is unset
5. Optional: Formspree forward (`FORMSPREE_FORM_ID=mjywnowo`) and owner notify (`ADMIN_EMAIL`)

Honeypot + rate limit on the API. Unsubscribe: `GET /unsubscribe?token=...` (also linked from the thank-you email / CSV export).

```html
<form id="waitlist" action="/api/waitlist" method="POST">
```

Local override: `window.MURALLERY_WAITLIST_URL` (e.g. `http://localhost:3000/api/waitlist`).

## SEO, analytics & privacy (public site)

| File | Role |
| --- | --- |
| `js/site-config.js` | Single config: `GTM_CONTAINER_ID`, social URLs, consent/UTM keys, same-origin `API_BASE` |
| `js/gtm-boot.js` | Consent Mode v2 defaults + standard GTM head loader (`gtm.js`) |
| `js/site.js` | Cookie banner, consent updates, dataLayer events, UTM, footer social |
| `privacy.html` | Plain-language privacy & cookie policy |
| `sitemap.xml` | Static URLs (home, blog index, map, privacy); posts come from `/sitemap-blog.xml` |
| `robots.txt` | Points at static sitemap + same-origin `sitemap-blog.xml`; disallows `/admin` |
| `og.png` | Default 1200×630 share image |

**Google Tag Manager** container `GTM-M6NQDDNB` loads on every public page (head script + `<noscript>` iframe). Before the loader, Consent Mode v2 defaults `analytics_storage`, `ad_storage`, `ad_user_data`, and `ad_personalization` to **denied**. Accept (or a remembered Accept) calls `consent update` → **granted**. Decline keeps storage denied.

**GA4 belongs in GTM.** The standalone GA4/`gtag.js` loader stays disabled while `GTM_CONTAINER_ID` is set (avoids double-counting). Configure the GA4 tag inside the GTM container.

Cookie consent is remembered in `localStorage`. Waitlist submits push `waitlist_submit` / `waitlist_success` / `waitlist_error` to `dataLayer` when consented (for GTM triggers). Landing `utm_*` + referrer are stored in `sessionStorage` and sent as an optional `utm` object on the waitlist API JSON body.

Footer social links render only from non-empty entries in `SOCIAL_LINKS` inside `js/site-config.js` (empty by default — no placeholder URLs).

### What Jack must supply

1. **GTM** — container ID is already `GTM-M6NQDDNB` in `js/site-config.js`; publish a GA4 tag (and any other tags) inside that container.
2. **Google Search Console** DNS (or HTML) verification for `murallery.com`.
3. **Social profile URLs** — fill `SOCIAL_LINKS` in `js/site-config.js` when ready (Instagram, X, etc.).
4. **Resend** — create API key; verify `murallery.com` in Resend; add SPF/DKIM (and MX on `send`) in Cloudflare; set Vercel `RESEND_API_KEY` + `MAIL_FROM` (see `backend/README.md`).

## Brand assets

| File | Role |
| --- | --- |
| `favicon.svg` | Browser tab icon |
| `apple-touch-icon.png` | 180×180 home-screen icon |
| `og.png` | 1200×630 Open Graph / social share image |
| `CNAME` | Custom domain record (`murallery.com`) — kept for reference; DNS points at Vercel |

## Deploy (Vercel + Supabase)

1. Push to `main` (Vercel deploys from the connected GitHub repo).
2. Vercel project env (production):
   - `DATABASE_URL` — Supabase Postgres **transaction pooler** (port **6543**)
   - `BASE_URL` / `SITE_URL` — `https://murallery.com`
   - `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`
   - Waitlist mail: `RESEND_API_KEY`, `MAIL_FROM` (e.g. `Murallery <hello@murallery.com>`); optional `FORMSPREE_FORM_ID=mjywnowo`
   - Optional: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, Google OAuth keys
3. Apply SQL in [`supabase/migrations/`](./supabase/migrations/) on the Supabase project (or via Supabase CLI).
4. Domain: apex + `www` on the Vercel project; enable HTTPS.

Local API smoke: `node scripts/smoke-api-health.mjs`.

## Local preview

Open `index.html` in a browser, or from this directory:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then visit `http://127.0.0.1:8000`. For API-backed pages (waitlist, blog, map), also run `npm run dev` in `backend/` and set `window.MURALLERY_API_BASE = "http://localhost:3000"` (and optionally `window.MURALLERY_WAITLIST_URL`).

Quick checks:

```bash
node scripts/test-waitlist-form.mjs
node scripts/validate-seo.mjs
node scripts/build-blog-index.mjs --check
cd backend && npm test
```
