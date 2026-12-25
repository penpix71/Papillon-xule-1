# Papillon Xule

School management system for Ugandan schools (Nursery to S6). This is the Phase 1 core pilot: staff and parents only, no learner logins.

To put the app online, follow **[DEPLOY.md](DEPLOY.md)**, step by step.

## What is in here

- `backend/`: NestJS 10 + TypeORM + PostgreSQL API. Modules: users and roles, school setup, learners and guardians, admissions, attendance, assessments and marks, report cards (PDF), fees and mobile-money callbacks, expenses with approval chain, messaging (SMS outbox and sharing), dashboard, offline sync, audit log, per-page access matrix, and the application admin (registering schools).
- `frontend/`: Nuxt 3 (Vue 3) and Vuetify app. Attendance can be marked offline: changes wait on the device and are sent when the connection returns.
- `docs/index.html`: the whole app in one file. GitHub Pages publishes this file. It is built from `frontend/` (see below).
- `render.yaml`: describes the API and its database on Render.

## Requirements

- Node.js 22 and npm
- PostgreSQL 16 with a database user (defaults: user `xule`, password `xule`)

## Set up the database

```bash
createdb -U postgres xule_dev
createdb -U postgres xule_test   # used by the e2e tests only
```

Create the user if it does not exist:

```bash
psql -U postgres -c "CREATE USER xule WITH PASSWORD 'xule' CREATEDB;"
```

## Run the backend

```bash
cd backend
npm install
npm run build
PLATFORM_ADMIN_EMAIL=you@example.com PLATFORM_ADMIN_PASSWORD=at-least-12-chars npm start
```

`npm start` runs on `http://localhost:3000/api`. For development with reload: `npm run start:dev`.

The application admin is set from `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` each time the API starts. Without them there is no application admin, so no school can be registered from the app.

To load the demo school for local work: `npm run seed`. **Do not run the seed on a public or real database.** It creates demo accounts that share one password, set in `backend/src/seed/seed.ts`.

## Run the frontend

```bash
cd frontend
npm install
npm run dev       # http://localhost:3001
```

The frontend talks to the API at `http://localhost:3000/api` by default. To point it elsewhere, set `NUXT_PUBLIC_API_BASE` before starting or building.

### The one-file app for GitHub Pages

```bash
cd frontend
npm run build:single
```

This writes `docs/index.html` (about 3.9 MB). Scripts, styles and the icon font are all inside it, so the file works with nothing beside it. The API address defaults to `https://papillon-api-ed77.onrender.com/api`, the address of the live API. To use another address:

```bash
PAPILLON_API_BASE=https://your-api.example.com/api npm run build:single
```

The address is also on one line near the top of the file (`window.PAPILLON_API_BASE`), so it can be changed by editing that line.

Publishing needs two things beyond the file:

1. **The API must be running on the internet, on https.** A GitHub Pages site is https, and browsers block calls from it to a plain http API. GitHub Pages cannot run the API.
2. **The API must allow the site's address.** Set `CORS_ORIGIN` to the site's origin, for example `https://<user>.github.io`. The origin is the scheme and host only, with no path. Several origins can be listed, separated by commas.

The app uses `#/` links (for example `#/learners`), which GitHub Pages serves with no extra setup. Opening the file straight from disk (`file://`) or from a phone's file viewer does not reach the API. Publish it on GitHub Pages.

### Hosting the API

`backend/Dockerfile` builds the API into a container. `render.yaml` describes the API and its Postgres database for Render. **[DEPLOY.md](DEPLOY.md)** has the full steps.

Before real school data goes in:

- Do not seed the public database. The demo accounts share the password set in `backend/src/seed/seed.ts`.
- Replace `DB_SYNC=true` with migrations. Migrations are not built yet.
- Connect a real SMS provider and email provider. Until then, password reset codes are written to the service logs, not sent. Keep `EXPOSE_RESET_TOKEN=false`.
- Render's free web services sleep when idle, so the first visit after a quiet spell is slow. Uploaded receipts are kept on the service's disk, which a free service loses on restart. Put a persistent disk on `/app/storage` for real use. Render's free database plan has a time limit; check Render's current terms before relying on it.

### Screens

- **Application admin (`#/platform/login`)**: for the owner of the app only. Registers a school, creates its head teacher account with a temporary password and a staff sign-up code, and gives the sign-in details in one message (copy, WhatsApp or email). Can make a new temporary password for a school's head teacher.
- **Sign in, sign up, forgot password**: sign-up asks for the school's sign-up code. The account waits until an admin approves it. Forgot password sends a six-digit reset code by email, and by SMS when the account has a phone number. The code lasts 15 minutes, takes five tries, and a new one can be requested once a minute. In the development build the code is shown on screen.
- **Temporary password**: a head teacher who signs in with a temporary password is taken to Change password first, and can use the rest of the app once they have chosen their own.
- **Dashboard**: the results and attendance summary the signed-in person may see.
- **Learners**: list, enrol, learner page with details, guardians and the medical record (nurse and head teacher only).
- **Admissions, attendance, marks, report cards, fees, expenses, messages**: the day-to-day work of each role.
- **Settings**: people and access (approve sign-up requests, add a person, roles, switch accounts on or off), school setup (school details, grade bands, years and terms, classes, learning areas), fee structures, and access by page. The head teacher and the IT admin can edit school setup.
- **Audit log**: every change to school data.
- **Change password**: top bar, for the signed-in person.

### Demo accounts (local only)

`npm run seed` creates one school ("Sample School") with the staff sign-up code `SAMPLE-2026`, and these accounts. All use the shared demo password set in `backend/src/seed/seed.ts`. These are for local demo use only. The test build reads the same password from the `DEMO_PASSWORD` environment variable when it is built.

| Login | Role |
|---|---|
| head@sample.test | Head teacher |
| dos@sample.test | Director of studies |
| hod.sciences@sample.test | Head of department |
| class.s3@sample.test | Class teacher, S.3A |
| teacher@sample.test | Subject teacher |
| bursar@sample.test | Bursar |
| registrar@sample.test | Registrar |
| nurse@sample.test | Nurse |
| itadmin@sample.test | IT admin |

Log in with `POST /api/auth/login` and send the token as `Authorization: Bearer <token>`.

### Test build: any role, no password (local only)

`npm run build:test` writes `papillon-xule-test.html` **one folder above the project**, so it never lands in the GitHub copy. It holds the demo accounts and their password, which must not be published.

1. Seed the local database: `cd backend && npm run seed`.
2. Start the API with `CORS_ORIGIN=*` so a file opened from disk may call it. Use `*` on this computer only. The published API keeps its own origin.
3. Build the test file: `cd frontend && npm run build:test`.
4. Open `papillon-xule-test.html` in Chrome, choose a role, and try the app. **Switch role** returns to the list. The API address box holds `http://localhost:3000/api`.

On a phone: put the phone on the same Wi-Fi, find this computer's address (for example `192.168.1.20`), and serve the test folder from this computer, for example `npx --yes serve ../../papillon-xule-test`. On the phone, open the address that `serve` shows, then type `http://192.168.1.20:3000/api` into the API address box. Opening the file directly on a phone often does not work.

## Subscriptions and printing

The application admin sets each school's plan when registering it (amount per cycle, cycle, and the day it starts) and can change it on the school's page. Each cycle creates an invoice due on its start day.

- **Overdue**: an invoice still unpaid after its due day is overdue. The school then has 30 days, counted from the oldest unpaid due day, before printing and exports pause. The application admin can give more time on the school's page.
- **Paused**: report card PDFs, fee receipts and the learners CSV stop with a message. Marks, fee postings, fee payments and messages keep working. Balances and report card marks and positions show as "Held" until the balance is cleared.
- **Cleared**: a payment goes to the oldest unpaid invoice first. When nothing is owed, the school is paid up at once.
- A school with no plan is never restricted.

## Tests

```bash
cd backend
npm test            # unit tests (permissions, calculations, streaks, utilities)
npm run test:e2e    # end-to-end tests against xule_test; the suite resets that database
```

The e2e setup forces `DB_NAME=xule_test`, so it never touches `xule_dev`. The end-to-end tests include the application admin: registering a school, the handover, the temporary password and the refusal of tokens across roles.

The frontend has no automated tests in the repository yet. Its screens were checked in a browser during development.

## Configuration (environment variables)

The backend and the frontend read their settings from environment variables. A `.env` file is not loaded automatically, so set the variables in the shell or in your host's settings.

| Variable | Default | Notes |
|---|---|---|
| `PORT` | 3000 | Render sets this itself. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | localhost, 5432, xule, xule, xule_dev | |
| `DB_SYNC` | true | Schema sync. **Set to false in production** once migrations exist. |
| `JWT_SECRET` | dev-only value | **Must be set in production.** |
| `JWT_TTL` | 8h | Token lifetime. |
| `CORS_ORIGIN` | http://localhost:3001 | Frontend origins allowed to call the API, comma-separated, for example `https://<user>.github.io`. |
| `APP_URL` | http://localhost:3001/ | The address the app is opened at. The sign-in details sent to a school link to it. Set it to the GitHub Pages address. |
| `PLATFORM_ADMIN_EMAIL` | empty | The application admin's sign-in email. Without it, no school can be registered. |
| `PLATFORM_ADMIN_PASSWORD` | empty | The application admin's password, at least 12 characters. Applied on every start. **Must be set in production.** |
| `UPLOAD_DIR` | ./storage | Expense receipts. |
| `SMS_PROVIDER` | console | `console` logs messages to the terminal (dev only, logs message text). `http` posts to `SMS_API_URL` with `SMS_API_KEY`. |
| `SMS_SENDER_ID` | XULE | |
| `EMAIL_PROVIDER` | console | `console` logs emails to the terminal (dev only). `http` posts to `EMAIL_API_URL` with `EMAIL_API_KEY`. |
| `EMAIL_API_URL`, `EMAIL_API_KEY` | empty | Used when `EMAIL_PROVIDER=http`. |
| `EMAIL_FROM` | Papillon Xule <no-reply@papillon.example> | Sender address for emails. |
| `CALLBACK_SECRET` | dev value | Shared secret for mobile-money and SMS delivery callbacks (`x-callback-secret` header). **Must be set in production.** |
| `EXPENSE_HEAD_THRESHOLD` | 500000 | Expenses at or above this amount (UGX) need head teacher approval. |
| `OUTBOX_ENABLED` | true | Background SMS sender. |
| `EXPOSE_RESET_TOKEN` | false | Returns the password-reset code in the API response. Dev and tests only; leave it off on any public server. |
| `NODE_ENV=production` | (set by the Dockerfile) | The API refuses to start unless `JWT_SECRET` and `CALLBACK_SECRET` are set. |
| `PAPILLON_API_BASE` | https://papillon-api-ed77.onrender.com/api | Build time, `npm run build:single`: the API address written into `docs/index.html`. |
| `NUXT_PUBLIC_API_BASE` | http://localhost:3000/api | Frontend development and normal builds: where the API is. |

## Access control

Each page has actions (view, edit, print, share, save, delete, message, and others specific to the page). Defaults are set per role. The admin can change them per role with `PUT /api/access/grants`; the current matrix is at `GET /api/access/matrix`.

Rules that cannot be changed by the admin:

- Each editable page keeps at least one role that can edit it. The API refuses a change that would leave a page with no editor.
- Locking and reopening marks: only the director of studies and head teacher. Teachers cannot change marks once locked.
- Report card approval: head teacher only.
- Bursar cannot enter marks. Teachers, class teachers and HODs cannot record fees. The IT admin cannot read medical records.
- Nobody approves their own expense.
- Medical records: nurse only, and every read is logged.
- A learner always has one primary guardian.

Permission changes apply immediately. A user's roles are carried in the login token, so a role change takes effect at the next login (up to 8 hours for an existing token).

Messaging is its own permission. A role can message without being able to view or edit the page it came from.

The application admin is a separate account. Its sign-in cannot open school pages, and a school sign-in cannot open the application admin pages.

## Known limits (pilot)

- No learner logins in this version. Staff and parents only. Parent sign-up waits for the parent portal.
- Print and save are enforced at the export endpoints (PDF, receipts, CSV). The screen can still be photographed.
- The access cache is per server process. Run one instance for the pilot.
- Schema is created by sync in dev and test. Production needs migrations.
- SMS, email and mobile-money providers are placeholders until a provider is chosen. In development, reset codes are logged to the terminal and shown on the login screen. Production needs a real email and SMS provider before password reset works for real users.
- Temporary passwords are shown once, in the handover screen, and stored only as hashes. The server never emails or texts a password; the application admin sends the message by WhatsApp or email. Making a new temporary password ends the old one at once, but a session that is already open stays signed in until it expires (up to 8 hours).
- Sign-in is by email only. Google and Office sign-in are not built.
- Academic years and terms can be added and made current, but not edited or deleted. Guardians and fee structures cannot be deleted.
- Subscription payments are recorded by hand by the application admin. Nothing is taken automatically, and a school cannot pay ahead (there is no credit balance). SMS is not paused for an overdue school.
- Primary-level CBC grading and later phases are not built.

## Audit

Every change to school data is written to `audit_logs`. The database blocks updates and deletes on that table. The IT admin can read it (`GET /api/audit`).
