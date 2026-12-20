# Papillon Xule

School management system for Ugandan schools (Nursery to S6). This is the Phase 1 core pilot: staff and parents only, no learner logins.

## What is in here

- `backend/`: NestJS 10 + TypeORM + PostgreSQL API. Thirteen modules: users and roles, school setup, learners and guardians, admissions, attendance, assessments and marks, report cards (PDF), fees and mobile-money callbacks, expenses with approval chain, messaging (SMS outbox and sharing), dashboard, offline sync, audit log, and the per-page access matrix.
- `frontend/`: Nuxt 3 (Vue 3) and Vuetify progressive web app. It can be installed on a phone. Attendance can be marked offline: changes wait on the device and are sent when the connection returns.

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
npm run seed      # loads demo data (skipped if "Sample School" already exists)
npm run build
npm start         # http://localhost:3000/api
```

For development with reload: `npm run start:dev`.

## Run the frontend

```bash
cd frontend
npm install
npm run dev       # http://localhost:3001
```

The frontend talks to the API at `http://localhost:3000/api` by default. To point it elsewhere, set `NUXT_PUBLIC_API_BASE` before starting or building.

### One HTML file for GitHub Pages

`npm run build:single` (in `frontend/`) builds the whole app into one file, `frontend/single-file/papillon-xule.html`. Scripts, styles and the icon font are inside it, so it works with no other files beside it.

```bash
cd frontend
PAPILLON_API_BASE=https://api.your-school.example/api npm run build:single
```

The API address is also on one line near the top of the file (`window.PAPILLON_API_BASE`), so it can be changed by editing the file.

Publishing needs two things beyond the file:

1. **The API must be running on the internet, on https.** A GitHub Pages site is https, and browsers block calls from it to a plain http API. The API needs its own Postgres database and a server that stays on. GitHub Pages cannot run it.
2. **The API must allow the site's address.** Set `CORS_ORIGIN` to the site's origin, for example `CORS_ORIGIN=https://<user>.github.io`. The origin is the scheme and host only, with no path. Several origins can be listed, separated by commas.

The file uses `#/` links (for example `#/learners`), which GitHub Pages serves without any extra setup. Opening the file straight from disk (`file://`) does not reach the API. Publish it, or serve the folder with any static server.

### Hosting the API

`backend/Dockerfile` builds the API into a container. `render.yaml` at the repository root describes the API and its Postgres database on Render. The steps below are for a test deployment.

1. Push the repository to GitHub.
2. In Render, choose **New > Blueprint**, select the repository, and enter `CORS_ORIGIN` when asked. Use your GitHub Pages address, scheme and host only, for example `https://<your-github-user>.github.io`.
3. When the first deploy finishes, run `node dist/seed/seed.js` once inside the service (use the service's shell, or any one-off command your host offers). This creates the demo school, the sign-up code `SAMPLE-2026`, and the demo accounts.
4. Rebuild the single-file app with the API's address and publish it again:
   `PAPILLON_API_BASE=https://<your-service>.onrender.com/api npm run build:single`

Before real school data goes in:

- Do not run the seed against a real school. The demo accounts all use `password123`. Change their passwords or switch them off.
- Replace `DB_SYNC=true` with migrations. Migrations are not built yet.
- Set `SMS_PROVIDER` and `EMAIL_PROVIDER` to real providers. Until then, reset codes and messages are only written to the service logs, so anyone who can read the logs can see them. Keep `EXPOSE_RESET_TOKEN=false`.
- Render's free plans sleep when idle and are for testing only. Uploaded receipts are kept on the service's disk, which a free service loses on restart. Put a persistent disk on `/app/storage` for real use.

### Screens

- **Sign in, sign up, forgot password**: sign-up asks for the school's sign-up code (demo code `SAMPLE-2026`). The account waits until an admin approves it. Forgot password sends a six-digit reset code by email, and by SMS when the account has a phone number. The code lasts 15 minutes, takes five tries, and a new one can be requested once a minute. In the development build the code is shown on screen.
- **Dashboard**: the results and attendance summary the signed-in person may see.
- **Learners**: list, enrol, learner page with details, guardians and the medical record (nurse and head teacher only).
- **Admissions, attendance, marks, report cards, fees, expenses, messages**: the day-to-day work of each role.
- **Settings**: people and access (approve sign-up requests, add a person, roles, switch accounts on or off), school setup (school details, grade bands, years and terms, classes, learning areas), fee structures, and access by page. The head teacher and the IT admin can edit school setup.
- **Audit log**: every change to school data.
- **Change password**: top bar, for the signed-in person.

### Demo accounts

The seed creates one school ("Sample School") and these accounts. All use the password **`password123`**. This password is for demo data only. Change it or remove the accounts before any real use.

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

## Tests

```bash
cd backend
npm test            # unit tests (permissions, calculations, streaks, utilities)
npm run test:e2e    # end-to-end tests against xule_test; the suite resets that database
```

The e2e setup forces `DB_NAME=xule_test`, so it never touches `xule_dev`. The frontend has no automated tests in the repository yet. Its screens were checked in a browser during development.

## Configuration (environment variables)

The backend and the frontend read their settings from environment variables. A `.env` file is not loaded automatically, so set the variables in the shell or in your process manager.

| Variable | Default | Notes |
|---|---|---|
| `PORT` | 3000 | |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | localhost, 5432, xule, xule, xule_dev | |
| `DB_SYNC` | true | Schema sync. **Set to false in production** and run migrations instead. |
| `JWT_SECRET` | dev-only value | **Must be set in production.** |
| `JWT_TTL` | 8h | Token lifetime. |
| `CORS_ORIGIN` | http://localhost:3001 | Frontend origins allowed to call the API, comma-separated, for example `https://<user>.github.io,http://localhost:3001`. |
| `UPLOAD_DIR` | ./storage | Expense receipts. |
| `SMS_PROVIDER` | console | `console` logs messages to the terminal (dev only, logs message text). `http` posts to `SMS_API_URL` with `SMS_API_KEY`. |
| `SMS_SENDER_ID` | XULE | |
| `EMAIL_PROVIDER` | console | `console` logs emails to the terminal (dev only). `http` posts to `EMAIL_API_URL` with `EMAIL_API_KEY`. |
| `EMAIL_API_URL`, `EMAIL_API_KEY` | empty | Used when `EMAIL_PROVIDER=http`. |
| `EMAIL_FROM` | Papillon Xule <no-reply@papillon.example> | Sender address for emails. |
| `CALLBACK_SECRET` | dev value | Shared secret for mobile-money and SMS delivery callbacks (`x-callback-secret` header). **Must be set in production.** |
| `EXPENSE_HEAD_THRESHOLD` | 500000 | Expenses at or above this amount (UGX) need head teacher approval. |
| `OUTBOX_ENABLED` | true | Background SMS sender. |
| `EXPOSE_RESET_TOKEN` | true | Returns the password-reset code in the API response, and the login screen shows it. Dev only. **Set to false in production.** |
| `NUXT_PUBLIC_API_BASE` | http://localhost:3000/api | Frontend: where the API is. Set it before building for production. |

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

## Known limits (pilot)

- No learner logins in this version. Staff and parents only. Parent sign-up waits for the parent portal.
- Print and save are enforced at the export endpoints (PDF, receipts, CSV). The screen can still be photographed.
- The access cache is per server process. Run one instance for the pilot.
- Schema is created by sync in dev and test. Production needs migrations.
- SMS, email and mobile-money providers are placeholders until a provider is chosen. In development, reset codes are logged to the terminal and shown on the login screen. Production needs a real email and SMS provider before password reset works for real users.
- Sign-in is by email only. Google and Office sign-in are not built.
- Academic years and terms can be added and made current, but not edited or deleted. Guardians and fee structures cannot be deleted.
- Primary-level CBC grading and later phases are not built.

## Audit

Every change to school data is written to `audit_logs`. The database blocks updates and deletes on that table. The IT admin can read it (`GET /api/audit`).
