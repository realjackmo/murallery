# Murallery — coming soon

Static waitlist landing page for [murallery.com](https://murallery.com), served from this repo via **GitHub Pages**.

## Backend (auth + admin)

Node API and branded admin UI live in [`backend/`](./backend/). GitHub Pages cannot host it. Deploy on **Render** free tier via repo-root [`render.yaml`](./render.yaml) (service `murallery-admin`, rootDir `backend`, `npm install` / `npm start`). See [`backend/README.md`](./backend/README.md) for env vars, Google OAuth, artists/works CSV format, and the Jack deploy checklist. Public artist pages: `{ADMIN_BASE}/artists`.

**SQLite on Render free is ephemeral** (`SQLITE_PATH=/tmp/murallery.sqlite`) — data may reset on redeploy/restart. Prefer that workable free setup until a paid disk or Postgres is needed.

```bash
cd backend
cp .env.example .env   # fill SESSION_SECRET, ADMIN_*, optional Google keys
npm install
npm run dev
```

## Edit copy

Landing page copy, layout, and styles live in `index.html` (inline `<style>` + `<script>`). Update the hero, “what it is” cards, or footer there.

## Blog

Blog landing page at `blog/index.html` → https://murallery.com/blog/: intro + preview cards that link into each post (no searchable table).

Posts:

- `blog/eduardo-kobra/` → https://murallery.com/blog/eduardo-kobra/
- `blog/_welcome/` — draft (underscore prefix); not on the public index, post URL, or sitemap
- Wikimedia Commons photos for the Kobra piece live under `blog/eduardo-kobra/images/` with on-page credits.

The public Blog on GitHub Pages is **static HTML** (not the Render admin API). Unpublishing in admin only changes SQLite on Render; to hide a post from murallery.com you must draft or remove the static folder and rebuild the index/sitemap.

### Adding a new post

1. Copy `blog/eduardo-kobra/` (or another published post) to `blog/<new-slug>/` and write the article.
2. In its `<head>`, set: `<title>`, `og:title`, `og:url`, `description`, `author`, `article:published_time`, and optional `article:tag` lines.
3. Set the visible byline, e.g. `Dec 8, 2026 · @Jack Molchanov`, and the breadcrumb's last item.
4. Rebuild the index cards + sitemap and commit both:

```bash
node scripts/build-blog-index.mjs          # rewrites post cards + sitemap blog URLs
node scripts/build-blog-index.mjs --check  # exits 1 if either is out of date (CI)
```

Drafts: name the folder `_…` (excluded from Pages URL, index, sitemap, and blog seed) or add `<meta name="robots" content="noindex">` (left out of the public index/sitemap; seeded into admin as **unpublished** so a Render `/tmp` SQLite reset cannot re-publish it). Public headers show Blog only (brand/logo links home; no Home, Artists, or Login); Artists stay reachable via admin / direct URL.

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
| `sitemap.xml` | Public URLs only (home, blog, posts, privacy) |
| `robots.txt` | Points at the sitemap; disallows `/admin` |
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
