# vestibulon2

## Local development (Docker + Postgres)

This repo uses a PostgreSQL database (`DATABASE_URL`) with Drizzle, and local development runs the API via Vite middleware under `/api/*`.

### Prereqs

- Docker Desktop (or Docker Engine) with `docker compose`
- Node + npm (only needed if you want to run commands on the host instead of inside Docker)

### 1) Create your env file

Copy the example env file and edit as needed:

```bash
cp .env.example .env
```

Notes:
- For Docker dev, `docker-compose.yml` overrides `DATABASE_URL` inside the app container to use the `db` service.
- If you use WorkOS-authenticated flows, you must also set `WORKOS_API_KEY`, `WORKOS_CLIENT_ID`, and `WORKOS_COOKIE_PASSWORD` in `.env`.
- By default the database is **not** exposed to your host on port 5432 (to avoid port conflicts). It’s only reachable from other Docker services.

### 2) Start the stack

```bash
docker compose up --build
```

Then open `http://localhost:5173`.

### 3) Initialize the database schema

In another terminal:

```bash
npm run docker:db:migrate
```

Alternatively (no migrations, just push schema):

```bash
npm run docker:db:push
```

### Useful commands

- Logs: `npm run docker:logs`
- Stop: `npm run docker:down`

## Web Push notifications

Web Push requires HTTPS in production (localhost is allowed for development).
Generate VAPID keys once, then configure `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `CRON_SECRET` as shown in
`.env.example`. Apply the latest database migration before enabling
notifications.

The Vercel cron in `vercel.json` checks for due reminders on each quarter hour.
This requires a Vercel plan that supports 15-minute cron jobs. If the deployment
uses a different scheduler, call `GET /api/cron/push-reminders` on the same
quarter-hour boundaries with `Authorization: Bearer <CRON_SECRET>`.

## Local development (without Docker)

If you prefer to run everything on your machine:

1) Create `.env` from `.env.example` and ensure `DATABASE_URL` points to a reachable Postgres (example uses `localhost:5432`).\n+2) Start a local Postgres (or use `./start-database.sh`).\n+3) Run `npm install` then `npm run dev`.


## Railway production deployment

The `web` service serves the React build and API from one origin using
`npm run build` and `npm start`. It listens on Railway's `PORT` (default 3000).
`GET /health` is the service health check. Railway service settings configure
build/start commands, health checks, restart policy, and disabled sleeping.

Set the database, WorkOS, session, and VAPID variables from `.env.example` in
Railway. Use the hosted database URL, never a localhost URL. Keep VAPID and
session secrets stable across deploys. `ENABLE_PUSH_SCHEDULER=true` enables the
internal reminder scheduler, which checks at :00, :15, :30, and :45 with overlap
protection and database deduplication. New practice times use those same minutes
in the patient's time zone. Existing off-quarter practice times are preserved
and their reminders go out at the next quarter hour. Downtime covering a
scheduled check can miss reminders.

The Railway production service deploys pushes to GitHub's `main` branch.
For a manual deployment, deploy local changes with `npx @railway/cli up` after linking the Railway project.
The Railway upload excludes local environment files, native app folders, Git,
and dependencies through `.railwayignore`. Native app builds must set
`VITE_API_BASE_URL` to the Railway HTTPS URL, then sync/rebuild Capacitor.
Browser push subscriptions belong to their original website origin, so users
must enable notifications again when moving to a new hostname.

## Clinic-managed patient accounts

Apply the database migrations before deploying this version. To enable
**Create without personal email**, set `PATIENT_ACCOUNT_DOMAIN` on the existing
Railway web service to a dedicated subdomain you control. Publish a single
null MX record (priority `0`, target `.`) for that subdomain. Keep it reserved
for account identifiers and retain control of its registration and DNS.

Before enabling the feature in production, use the intended WorkOS settings
to test that a synthetic account can be created, can set its password and
sign in, and cannot receive credential emails through any enabled hosted
WorkOS sign-in or recovery flow. Confirm the same behavior using the actual
DNS configuration.

Clinicians hand the patient their username and one-time code in person. The
patient selects **I have a code from the clinic** on the sign-in screen,
sets their password, and then signs in normally. Codes expire after 15 minutes.
For recovery, verify the patient's identity, then use **Issue a new code** in
the patient list. A new code replaces any unused code. If password setup fails
after the code has been accepted, issue a fresh code.
