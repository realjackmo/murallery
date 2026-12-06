# Murallery backend (auth + admin)

Node/Express API and admin UI for Murallery. The marketing site stays static on **GitHub Pages** (`murallery.com`); this app does **not** run on Pages. Run it locally (or host it on any Node host) under this `backend/` folder.

## What it does

- **Login** at `/login` — email/password and optional Google OAuth
- **Admin** at `/admin` (session-protected) — waitlist CRUD + blog post CRUD
- **Public waitlist signup** — `POST /api/waitlist` with `{ "email": "..." }` (for when the home form points here)
- **Public blog JSON** — `GET /api/blog/public` and `GET /api/blog/public/:slug` (for eventual static export)

## Stack

- Express, Passport (local + Google), `express-session` (SQLite session store)
- SQLite via `better-sqlite3` (no external DB required for local/dev)
- Passwords hashed with **bcrypt** (12 rounds)
- Secure cookies: `httpOnly`, `sameSite=lax`, `secure` in production

## Schema

| Table | Purpose |
| --- | --- |
| `users` | Admin accounts (`email`, optional `password_hash`, optional `google_id`) |
| `waitlist_emails` | Waitlist (`email`, `source`, `notes`, `created_at`) |
| `blog_posts` | Posts (`slug`, `title`, `body`, `body_format` markdown\|html, `published`, dates) |

Sessions are stored in a separate `sessions.sqlite` next to the app DB.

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
- http://localhost:3000/health

On first boot with no users, the process creates an admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## Environment variables

See [`.env.example`](./.env.example). Required for a useful local run:

| Variable | Notes |
| --- | --- |
| `SESSION_SECRET` | Long random string |
| `SQLITE_PATH` | Default `./data/murallery.sqlite` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Bootstrap admin (first start only) |
| `BASE_URL` | e.g. `http://localhost:3000` — used for Google callback |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional until you enable Google |
| `FORMSPREE_FORM_ID` | Docs / future import (`mjywnowo` on the live site) |
| `DATABASE_URL` | Placeholder for a future Postgres move — unused while on SQLite |

### Google OAuth (Jack must fill in)

1. Open [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
2. Create an **OAuth 2.0 Client ID** (Web application).
3. Authorized JavaScript origins: your `BASE_URL` (e.g. `http://localhost:3000`).
4. Authorized redirect URI: `{BASE_URL}/auth/google/callback`.
5. Copy Client ID and Client Secret into `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
6. Restart the server. The login page shows **Continue with Google** when both are set.

Google sign-in only succeeds for an **existing** admin email (or the bootstrap `ADMIN_EMAIL` when the users table is empty). It will not open the admin to arbitrary Google accounts.

## Waitlist + Formspree

Today the static homepage posts to Formspree (`mjywnowo`). Options later:

1. Keep Formspree and periodically import into admin (manual add with source `formspree` / `import` for now).
2. When this backend is hosted, point the home form at `POST {BASE_URL}/api/waitlist`.

Admin can always create/edit/delete waitlist rows regardless of source.

## Blog → static site

Posts live in SQLite. Published posts are available at `/api/blog/public`. A future step can export them into `blog/<slug>/index.html` for GitHub Pages; that export is not in this PR.

## Security notes

- Do not commit `.env` or `data/*.sqlite`.
- Change `ADMIN_PASSWORD` after first login in any shared environment.
- Production requires a strong `SESSION_SECRET` and `NODE_ENV=production` (enables secure cookies).
- Protect the host with HTTPS in production so OAuth and cookies stay safe.

## Scripts

| Command | Meaning |
| --- | --- |
| `npm start` | Run server |
| `npm run dev` | Run with `--watch` |
| `npm run db:init` | Create/migrate DB + bootstrap admin, then exit |
