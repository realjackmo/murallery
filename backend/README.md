# Murallery backend (auth + admin)

Node/Express API and admin UI for Murallery. The marketing site stays static on **GitHub Pages** (`murallery.com`); this app does **not** run on Pages. Run it locally (or host it on any Node host) under this `backend/` folder.

## What it does

- **Login** at `/login` — email/password and optional Google OAuth
- **Admin hub** at `/admin` (admin session required) with separate pages:
  - `/admin/waitlist` — waitlist CRUD, status, CSV export
  - `/admin/blog` — blog post CRUD
  - `/artists` — browse/filter roster (admin-only HTML)
  - `/admin/artists` — artists/works CRUD, CSV import/export
- **Public waitlist signup** — `POST /api/waitlist` with `{ "email": "..." }` and optional `{ "utm": { "utm_source", "utm_medium", "utm_campaign", "referrer" } }`
- **Public unsubscribe** — `GET /unsubscribe?token=...` marks the row unsubscribed and shows a confirmation page (no outbound email yet; tokens appear in CSV export)
- **Public blog JSON** — `GET /api/blog/public` (list + excerpts) and `GET /api/blog/public/:slug` (full published post; 404 if draft/missing). Short cache headers. CORS + CORP already allow `https://murallery.com`.
- **Blog sitemap** — `GET /sitemap-blog.xml` (and `/api/blog/sitemap.xml`) lists only published post URLs for the Pages post viewer (`/blog/post/?slug=…`)
- **Artists JSON** — `/api/artists/public` and `/api/artists/public/:slug` (HTML artist pages require admin login; not linked from public Home/Blog chrome)

## Stack

- Express, Passport (local + Google), `express-session` (SQLite session store)
- SQLite via `better-sqlite3` (no external DB required for local/dev)
- Passwords hashed with **bcrypt** (12 rounds)
- Secure cookies: `httpOnly`, `sameSite=lax`, `secure` in production

## Schema

| Table | Purpose |
| --- | --- |
| `users` | Admin accounts (`email`, optional `password_hash`, optional `google_id`) |
| `waitlist_emails` | Waitlist (`email`, `source`, `notes`, optional UTM/`referrer`, `unsubscribed`, `unsubscribe_token`, `created_at`) |
| `blog_posts` | Posts (`slug`, `title`, `body`, `body_format` markdown\|html, `published`, dates) |
| `artists` | Artist profiles (`slug`, `name`, `picture_url`, `picture_credit`, `picture_source_url`, `origin`, `based_in`, `origin_country`, `based_countries`, `status`, `short_bio`, `instagram`, `website`, optional `external_id`, `notes`) |
| `works` | Mural/work pins (`artist_id`, optional `external_id`, `name`, `year`, `type`, `country`, `city`, `address`, `lat`, `lng`, `coords_precision`, `status`, `about`, `note`, `source_url`) |
| `work_photos` | Photos for a work (`work_id`, `url`, `credit`, `source_url`, `source_name`, `alt`, `sort_order`) |

Sessions are stored in a separate `sessions.sqlite` next to the app DB. Uploaded artist/work pictures live under `data/uploads/` (or next to `SQLITE_PATH`) and are served at `/uploads/...`. Bundled public photos live under `src/public/img/artists/` and `src/public/img/works/` so they survive Render redeploys (never seed into `/uploads`).

## Artists works CSV import

In Admin → Artists → open an artist → **Import works CSV**. Prefer UTF-8 CSV. The legacy header still works:

```csv
name,country,city,lat,lng
Sunset Wall,Brazil,São Paulo,-23.5505,-46.6333
,France,Paris,48.8566,2.3522
```

The full seed header is also accepted (`work_ref,artist_id,artist,name,year,type,country,city,address,lat,lng,precision,status,about,source,note`). Extra columns are optional and case-insensitive.

| Column | Required | Notes |
| --- | --- | --- |
| `name` | no | Work title; blank allowed |
| `country` | yes | Country name |
| `city` | yes | City name |
| `lat` / `lng` | no* | Both blank = not pinned; only one blank is an error |
| `year`, `type`, `address`, `precision`, `status`, `about`, `source`, `note` | no | Mapped to the matching DB fields |

Header names are case-insensitive. Invalid rows abort the import (nothing is written). Do not invent map pins without real lat/lng.

## Artists / works / photos seed (bundled CSVs)

On boot, if the `artists` table is **empty**, the server seeds from:

- [`data/artists.csv`](./data/artists.csv) — 81 artists
- [`data/works.csv`](./data/works.csv) — 135 works (skip with `SEED_WORKS=0`)
- [`data/work_photos.csv`](./data/work_photos.csv) — 24 work photos

This is intentional for Render free tier: ephemeral SQLite resets still recreate the admin `/artists` roster.

| Artists CSV column | DB field |
| --- | --- |
| Artist ID | `external_id` |
| Artist / Slug | `name` / `slug` (slug falls back to slugify) |
| Picture / Picture credit / Picture source | `picture_url` / `picture_credit` / `picture_source_url` |
| Origin / Based in / Origin country / Based in country | `origin` / `based_in` / `origin_country` / `based_countries` |
| Status / Instagram / Website | same |
| Short bio | `short_bio` only (never append a “Read more: URL” line) |
| Read more / Collection / Handle check | `notes` (admin only) |

### Blog seed (static Blog → admin)

On boot, any `backend/seed/blog/<slug>/index.html` post that is **missing** from `blog_posts` is inserted. Folders starting with `_` are skipped. Posts with `<meta name="robots" content="noindex">` seed as **unpublished** (`published=0`) so a free-tier `/tmp` SQLite wipe cannot re-publish drafts. Other posts seed as published. Existing slugs are never overwritten (admin edits win until the DB is wiped). Disable with `SEED_BLOG=0`. Optional `BLOG_SEED_DIR` / `SITE_URL` for path and asset rewriting (relative `src`/`href` become `{SITE_URL}/blog/<slug>/…`, so keep public images under Pages `blog/<slug>/images/`).

The public murallery.com Blog is still GitHub Pages static HTML — admin unpublish alone does not remove a Pages post; draft or delete the static folder and rebuild `blog/index.html` + `sitemap.xml`.

Disable artist seed with `SEED_ARTISTS=0`. Manual CLI:

```bash
npm run import:artists
npm run import:artists -- --force   # wipe artists+works+photos and re-import
```

### Admin CSV export (durable edits)

On Render’s free tier the database resets on redeploy. After editing in Admin, download and commit the CSVs:

- `GET /api/artists/export/artists.csv`
- `GET /api/artists/export/works.csv`
- `GET /api/artists/export/work_photos.csv`

Buttons live in **Admin → Artists**. Workflow: edit → download → commit under `backend/data/` → next deploy seeds from them.

## Quick start

```bash
cd backend
cp .env.example .env
# edit .env — at least SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run dev
```

Open:

- http://localhost:3000/login
- http://localhost:3000/admin (after sign-in)
- http://localhost:3000/artists
- http://localhost:3000/health

On first boot with no users, the process creates an admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## Environment variables

See [`.env.example`](./.env.example). Required for a useful local run:

| Variable | Notes |
| --- | --- |
| `SESSION_SECRET` | Long random string |
| `SQLITE_PATH` | Default `./data/murallery.sqlite` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Bootstrap admin (first start only) |
| `BASE_URL` | e.g. `http://localhost:3000` — Google callback + `unsubscribe_url` in waitlist CSV (defaults to `http://localhost:3000`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional until you enable Google |
| `CORS_ORIGINS` | Comma-separated origins for public waitlist POST (default `https://murallery.com,https://www.murallery.com`) |
| `FORMSPREE_FORM_ID` | Live Formspree form ID (`mjywnowo`) — homepage also POSTs here |
| `SITE_URL` | Public site origin for brand/home links, unsubscribe page link, and blog asset URLs (default `https://murallery.com`) |
| `SEED_ARTISTS` | Set `0` to skip artist CSV seed on boot |
| `SEED_BLOG` | Set `0` to skip inserting missing Blog posts from `backend/seed/blog/` |
| `BLOG_SEED_DIR` | Optional override path to the seed HTML tree |
| `SEED_WORKS` | Set `0` to seed artists only (skip works + photos) |
| `DATABASE_URL` | Placeholder for a future Postgres move — unused while on SQLite |

### Google OAuth (Jack must fill in)

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
2. Create an **OAuth 2.0 Client ID** (Web application).
3. Authorized JavaScript origins: your `BASE_URL` (e.g. `http://localhost:3000`).
4. Authorized redirect URI: `{BASE_URL}/auth/google/callback`.
5. Copy Client ID and Client Secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
6. Restart the server. The login page shows **Continue with Google** when both are set.

Google sign-in only succeeds for an **existing** admin email (or the bootstrap `ADMIN_EMAIL` when the users table is empty). It will not open the admin to arbitrary Google accounts.

## Waitlist (public signup)

The static homepage dual-posts on submit:

1. Formspree (`https://formspree.io/f/mjywnowo`) with the original FormData UX
2. `POST {BASE_URL}/api/waitlist` with `{ "email": "..." }` so admin **Waiting list / Emails** shows the row (`source=api`)

Optional UTM attribution (unknown keys ignored; values truncated):

```json
{
  "email": "friend@example.com",
  "utm": {
    "utm_source": "instagram",
    "utm_medium": "social",
    "utm_campaign": "launch",
    "referrer": "https://murallery.com/"
  }
}
```

Payloads without `utm` keep working. Duplicate emails stay deduped (`200` + `alreadyExists: true`; existing row unchanged). Each row gets a stable random `unsubscribe_token` (backfilled on migrate for older DBs).

Either destination succeeding is enough for the success UX; a failure in one does not block the other. CORS allows `https://murallery.com` and
`https://www.murallery.com` by default (`CORS_ORIGINS` overrides). Helmet
`Cross-Origin-Resource-Policy` is `cross-origin` so the browser can read the JSON response.

### Admin Email list CSV + unsubscribe

- Admin UI: **Waiting list** shows Subscribed / Unsubscribed status.
- `GET /api/waitlist/export.csv` (admin session) — columns: `email`, `source`, `utm_source`, `utm_medium`, `utm_campaign`, `referrer`, `created_at`, `unsubscribed`, `unsubscribe_url`.
- Optional `?exclude_unsubscribed=1` (also a checkbox in the admin toolbar).
- `unsubscribe_url` is `{BASE_URL}/unsubscribe?token=...` (no outbound email provider yet).
- Public `GET /unsubscribe?token=...` marks `unsubscribed=1` and renders a simple branded confirmation page.

Admin can always create/edit/delete waitlist rows (sources: `manual`, `api`, `formspree`, `import`).
Formspree ID `mjywnowo` remains the live Formspree endpoint (also in `FORMSPREE_FORM_ID`).

## Blog → static site

Posts live in SQLite. Published posts power the GitHub Pages blog via `/api/blog/public` and `/api/blog/public/:slug` (and `/sitemap-blog.xml`). No static HTML export step — publish/unpublish in admin is enough after this backend is deployed.

## Security notes

- Do not commit `.env` or `data/*.sqlite`.
- Change `ADMIN_PASSWORD` after first login in any shared environment.
- Production requires a strong `SESSION_SECRET` and `NODE_ENV=production` (enables secure cookies).
- Protect the host with HTTPS in production so OAuth and cookies stay safe.

## Vercel + Supabase (feature-flagged)

Until cutover, **leave `DATABASE_URL` unset on Render** so SQLite keeps working. Vercel installs **repo-root** `package.json` (Node 22) so `api/index.js` can resolve `dotenv` and the Express stack; `better-sqlite3` / `connect-sqlite3` are optional and only loaded when `DATABASE_URL` is unset. `vercel.json` sets `includeFiles` for `backend/**` + migrations, and rewrites `/artists`, `/admin`, `/css/*`, `/js/*`, `/img/*` to the function (static `public/` files still win when present).

Activate Postgres/Storage only with env on the Vercel project:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Supabase Postgres pooler (port **6543** preferred). Enables Postgres + `connect-pg-simple` on the shared `session` table (TLS on by default for Supabase/Vercel; `PG_SSL=0` for local non-TLS) |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Admin image uploads → Storage at `artists/*` and `works/*` (optional; disk `/uploads` otherwise) |
| `SUPABASE_STORAGE_BUCKET` | Default `uploads` |
| `BASE_URL` / `SITE_URL` | After cutover: `https://murallery.com` |

Schema: `../supabase/migrations/`. Copy data: `npm run migrate:postgres` (needs `SQLITE_PATH` + `DATABASE_URL`). Local smoke: `node scripts/smoke-api-health.mjs`. Plan doc lives in the project store (`docs/vercel-supabase-migration-plan.md`).

## Deploy on Render (free web service)

Repo-root [`render.yaml`](../render.yaml) defines a Blueprint for a free Node web service:

| Setting | Value |
| --- | --- |
| Service name | `murallery-admin` |
| Runtime | Node **`22.22.0`** (`NODE_VERSION` + `engines.node`) |
| Plan | `free` |
| Root directory | `backend` |
| Build | `npm install` |
| Start | `npm start` |
| Health check | `GET /health` |
| Live URL | `https://murallery-j0sv.onrender.com` |

### SQLite on free tier (ephemeral)

Free Render instances have **no persistent disk**. The Blueprint sets `SQLITE_PATH=/tmp/murallery.sqlite` so the app can write. Sessions live in `sessions.sqlite` next to that path.

**Expect data loss** when the service redeploys, restarts, or the free instance recycles. Waitlist rows, blog drafts, and sessions may reset. That is acceptable for an early free setup; a paid disk or Postgres can come later.

Free web services also **spin down after ~15 minutes idle** and cold-start on the next request.

### Render environment checklist

Set these on the service (Blueprint fills non-secret defaults; secrets are Dashboard-only — never commit them):

| Variable | Required | Source / example |
| --- | --- | --- |
| `NODE_VERSION` | Yes | Blueprint: `22.22.0` (also pin in Dashboard if Blueprint did not apply) |
| `NODE_ENV` | Yes | Blueprint: `production` |
| `SQLITE_PATH` | Yes | Blueprint: `/tmp/murallery.sqlite` |
| `BASE_URL` | Yes | **Must be** `https://murallery-j0sv.onrender.com` in Render Dashboard (then redeploy once) |
| `SESSION_SECRET` | Yes | Dashboard — long random string (prod refuses the weak default) |
| `ADMIN_EMAIL` | Yes | Dashboard — bootstrap admin email (first boot only) |
| `ADMIN_PASSWORD` | Yes | Dashboard — strong bootstrap password |
| `GOOGLE_CLIENT_ID` | No | Dashboard — OAuth web client |
| `GOOGLE_CLIENT_SECRET` | No | Dashboard — OAuth secret; redirect `{BASE_URL}/auth/google/callback` |
| `PORT` | Auto | Set by Render — do not override |

After a failed deploy: open **Logs**, confirm `Using Node version 22.22.0` (not `(default)` / Node 24), then **Manual Deploy → Deploy latest commit**.

### Jack checklist (you must do this — agents cannot create your Render account)

1. Create a [Render](https://render.com) account and connect the **GitHub** repo `realjackmo/murallery`.
2. **New → Blueprint** (or Web Service) pointing at this repo / `render.yaml`. Confirm root dir `backend`, build `npm install`, start `npm start`, plan **Free**, Node **22.22.0**.
3. Fill the **Render environment checklist** above (`SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` at minimum).
4. Click **Deploy**. Wait for a green deploy; open `https://<your-service>.onrender.com/health`.
5. Sign in at `/login` with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Change the password after first login.
6. Confirm Dashboard `BASE_URL=https://murallery-j0sv.onrender.com` matches `admin/config.js`, then **Manual Deploy** once so OAuth/cookies use the right origin.
7. Optional Google: authorized origin = `BASE_URL`; redirect = `{BASE_URL}/auth/google/callback`.

### Live URL (Pages → Render)

Static Pages `admin/config.js` sets:

```js
window.ADMIN_BASE = "https://murallery-j0sv.onrender.com";
```

Then https://murallery.com/admin/ redirects to `{ADMIN_BASE}/login`.

## Scripts

| Command | Meaning |
| --- | --- |
| `npm start` | Run server (auto-seeds artists when table empty) |
| `npm run dev` | Run with `--watch` |
| `npm test` | Waitlist CORS, UTM, CSV export, and unsubscribe tests |
| `npm run db:init` | Create/migrate DB + bootstrap admin + seed artists if empty, then exit |
| `npm run import:artists` | Seed artists/works/photos from `data/*.csv` (no-op if not empty; `--force` replaces) |
