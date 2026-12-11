# Murallery backend (auth + admin)

Node/Express API and admin UI for Murallery. Production runs on **Vercel** (same project as the static site via repo-root `api/index.js` + `vercel.json`) with **Supabase** Postgres. Run it locally under this `backend/` folder with SQLite or a local Postgres URL.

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
- **Blog sitemap** — `GET /sitemap-blog.xml` (and `/api/blog/sitemap.xml`) lists only published post URLs for the public post viewer (`/blog/post/?slug=…`)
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

Sessions are stored in a separate `sessions.sqlite` next to the app DB (or the shared `session` table on Postgres). Uploaded artist/work pictures live under `data/uploads/` (or next to `SQLITE_PATH`) and are served at `/uploads/...`, or in Supabase Storage when configured. Bundled public photos live under `src/public/img/artists/` and `src/public/img/works/` (never seed into `/uploads`).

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

This keeps a durable default roster for empty databases (local SQLite or a fresh Postgres).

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

On boot, any `backend/seed/blog/<slug>/index.html` post that is **missing** from `blog_posts` is inserted. Folders starting with `_` are skipped. Posts with `<meta name="robots" content="noindex">` seed as **unpublished** (`published=0`) so an empty DB cannot re-publish drafts. Other posts seed as published. Existing slugs are never overwritten (admin edits win). Disable with `SEED_BLOG=0`. Optional `BLOG_SEED_DIR` / `SITE_URL` for path and asset rewriting (relative `src`/`href` become `{SITE_URL}/blog/<slug>/…`, so keep public images under `blog/<slug>/images/`).

The public murallery.com Blog index and post pages are API-driven; publish/unpublish in admin is enough (no static rebuild).

Disable artist seed with `SEED_ARTISTS=0`. Manual CLI:

```bash
npm run import:artists
npm run import:artists -- --force   # wipe artists+works+photos and re-import
```

### Admin CSV export

After editing in Admin, you can download and commit CSVs as a backup / seed source:

- `GET /api/artists/export/artists.csv`
- `GET /api/artists/export/works.csv`
- `GET /api/artists/export/work_photos.csv`

Buttons live in **Admin → Artists**. Workflow: edit → download → commit under `backend/data/` when you want the seed CSVs to match production.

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
| `FORMSPREE_FORM_ID` | Optional Formspree form ID (`mjywnowo`) — server forwards new signups as backup |
| `RESEND_API_KEY` | Resend API key for thank-you + owner notify. If unset, signup still succeeds (mail skipped + logged) |
| `MAIL_FROM` | Resend `from` address, e.g. `Murallery <hello@murallery.com>` (domain must be verified in Resend) |
| `SITE_URL` | Public site origin for brand/home links, unsubscribe page link, and blog asset URLs (default `https://murallery.com`) |
| `SEED_ARTISTS` | Set `0` to skip artist CSV seed on boot |
| `SEED_BLOG` | Set `0` to skip inserting missing Blog posts from `backend/seed/blog/` |
| `BLOG_SEED_DIR` | Optional override path to the seed HTML tree |
| `SEED_WORKS` | Set `0` to seed artists only (skip works + photos) |
| `DATABASE_URL` | Supabase/Postgres URL — when set, activates Postgres mode (required on Vercel production) |

### Google OAuth (Jack must fill in)

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
2. Create an **OAuth 2.0 Client ID** (Web application).
3. Authorized JavaScript origins: your `BASE_URL` (e.g. `http://localhost:3000`).
4. Authorized redirect URI: `{BASE_URL}/auth/google/callback`.
5. Copy Client ID and Client Secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
6. Restart the server. The login page shows **Continue with Google** when both are set.

Google sign-in only succeeds for an **existing** admin email (or the bootstrap `ADMIN_EMAIL` when the users table is empty). It will not open the admin to arbitrary Google accounts.

## Waitlist (public signup)

Homepage form → `POST /api/waitlist` (same-origin on Vercel):

1. **Validate** — client format check + server format / disposable / placeholder checks + DNS MX (or A) sanity. Honeypot `_gotcha` and per-IP rate limit apply.
2. **Store** — insert into `waitlist_emails` (`source=api`) so **Admin → Waiting list** shows the email with **Added** date.
3. **Thank-you email** — Resend HTTP API to the subscriber (includes unsubscribe link). Skipped (logged) when `RESEND_API_KEY` is unset; signup still returns success.
4. **Optional** — owner notify to `ADMIN_EMAIL`; Formspree forward via `FORMSPREE_FORM_ID` (best-effort, never fails signup).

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

Payloads without `utm` keep working. Duplicate emails stay deduped (`200` + `alreadyExists: true`; existing row unchanged; no second thank-you). Each row gets a stable random `unsubscribe_token` (backfilled on migrate for older DBs).

CORS allows `https://murallery.com` and `https://www.murallery.com` by default (`CORS_ORIGINS` overrides). Same-origin posts do not need CORS.

### Admin Email list CSV + unsubscribe

- Admin UI: **Waiting list** (`/admin/waitlist`) shows email, source, status, **Added** date, notes.
- `GET /api/waitlist/export.csv` (admin session) — columns: `email`, `source`, `utm_source`, `utm_medium`, `utm_campaign`, `referrer`, `created_at`, `unsubscribed`, `unsubscribe_url`.
- Optional `?exclude_unsubscribed=1` (also a checkbox in the admin toolbar).
- `unsubscribe_url` is `{BASE_URL}/unsubscribe?token=...` (also embedded in the thank-you email).
- Public `GET /unsubscribe?token=...` marks `unsubscribed=1` and renders a branded confirmation page.

Admin can always create/edit/delete waitlist rows (sources: `manual`, `api`, `formspree`, `import`).

## Blog → public site

Posts live in the database (SQLite locally, Supabase Postgres in production). Published posts power the public blog via `/api/blog/public` and `/api/blog/public/:slug` (and `/sitemap-blog.xml`). No static HTML export step — publish/unpublish in admin is enough.

## Security notes

- Do not commit `.env` or `data/*.sqlite`.
- Change `ADMIN_PASSWORD` after first login in any shared environment.
- Production requires a strong `SESSION_SECRET` and `NODE_ENV=production` (enables secure cookies).
- Protect the host with HTTPS in production so OAuth and cookies stay safe.

## Deploy on Vercel + Supabase

Repo-root `vercel.json` + `api/index.js` serve this Express app as a serverless function beside the static site. Vercel installs **repo-root** `package.json` (Node 22); `better-sqlite3` / `connect-sqlite3` are optional and only loaded when `DATABASE_URL` is unset. `vercel.json` sets `includeFiles` for `backend/**` + migrations, and rewrites `/artists`, `/admin`, `/css/*`, `/js/*`, `/img/*` to the function (static `public/` files still win when present).

### Production environment checklist

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes (prod) | Supabase Postgres **transaction pooler** (port **6543**). Enables Postgres + `connect-pg-simple` on the shared `session` table |
| `BASE_URL` | Yes | `https://murallery.com` — OAuth callback + waitlist `unsubscribe_url` |
| `SITE_URL` | Yes | `https://murallery.com` — brand/home links and blog asset rewriting |
| `SESSION_SECRET` | Yes | Long random string (prod refuses the weak default) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Yes | Bootstrap admin (first boot only when users table empty) |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | No | Admin image uploads → Storage at `artists/*` and `works/*` |
| `SUPABASE_STORAGE_BUCKET` | No | Default `uploads` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | OAuth; redirect `{BASE_URL}/auth/google/callback` |
| `CORS_ORIGINS` | No | Defaults include apex + www; same-origin requests do not need CORS |
| `RESEND_API_KEY` | No* | Thank-you + owner notify via Resend. *Unset = skip mail, signup still OK |
| `MAIL_FROM` | No | e.g. `Murallery <hello@murallery.com>` — verify domain in Resend + Cloudflare DNS |
| `FORMSPREE_FORM_ID` | No | Optional backup forward (`mjywnowo`) |

Schema: `../supabase/migrations/`. Copy data from SQLite: `npm run migrate:postgres` (needs `SQLITE_PATH` + `DATABASE_URL`). Local smoke: `node ../scripts/smoke-api-health.mjs`.

### Resend DNS (Cloudflare for murallery.com)

In Resend → Domains, add `murallery.com` (or a send subdomain), then create the records Resend shows. Typical Cloudflare entries (DNS only / grey cloud, not proxied):

| Type | Name | Content (example — copy exact values from Resend) | Priority |
| --- | --- | --- | --- |
| MX | `send` | `feedback-smtp.<region>.amazonses.com` | 10 |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` | — |
| TXT | `resend._domainkey` | DKIM `p=…` value from Resend | — |

Optional: add a DMARC TXT at `_dmarc` if you do not already have one. Then set Vercel env `RESEND_API_KEY`, `MAIL_FROM=Murallery <hello@murallery.com>` (or your verified address), and ensure `ADMIN_EMAIL=realjackmo@gmail.com`.

### Local vs production

- **Local:** leave `DATABASE_URL` unset to use SQLite under `SQLITE_PATH` (default `./data/murallery.sqlite`).
- **Vercel production:** set `DATABASE_URL` (and usually Supabase Storage). Do not rely on ephemeral `/tmp` SQLite for durable data.

`admin/config.js` and `js/site-config.js` use same-origin empty bases, so https://murallery.com/admin/ and public APIs hit this app on Vercel.

## Scripts

| Command | Meaning |
| --- | --- |
| `npm start` | Run server (auto-seeds artists when table empty) |
| `npm run dev` | Run with `--watch` |
| `npm test` | Waitlist signup/email, CORS, UTM, CSV export, and unsubscribe tests |
| `npm run db:init` | Create/migrate DB + bootstrap admin + seed artists if empty, then exit |
| `npm run import:artists` | Seed artists/works/photos from `data/*.csv` (no-op if not empty; `--force` replaces) |
