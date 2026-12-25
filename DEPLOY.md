# Put Papillon Xule online: step by step

You will end up with three things:

1. **The app**: a single web page on GitHub Pages, at `https://<your-github-user>.github.io/papillon-xule/`.
2. **The API and database**: on Render, which the app talks to.
3. **Your application admin sign-in**: the owner account that registers schools. Each school's head teacher then gets one message with their sign-in details.

Replace `<user>` with your GitHub username and `<repo>` with the repository name (`papillon-xule`) throughout.

---

## Step 0: Accounts you need

- **GitHub** account. Note your username.
- **Render** account (render.com). Sign up with GitHub so Render can read your repository.
- **Git**, or **GitHub Desktop**. Git is easiest for a folder this size. Check with `git --version`. If it is missing, install it from git-scm.com.

GitHub Pages on a free account needs a **public** repository.

---

## Step 1: Build the app file and check it

Run these in the project folder. They create `docs/index.html`, the file GitHub Pages publishes.

```bash
cd frontend
npm install
npm run build:single
```

The last lines should read `Wrote .../docs/index.html (3.9 MB)` and `API address in the file: https://papillon-api-ed77.onrender.com/api`. If there are errors, stop here and send them.

Check the backend builds:

```bash
cd ../backend
npm install
npm run build
npm test
```

All tests should pass. `npm test` takes a minute or two.

---

## Step 2: Create the GitHub repository and push the project

**Use Git or GitHub Desktop, not the website upload.** The website takes a limited number of files at a time, so files can be left out, and the API will then fail to build.

1. On github.com, click **New repository**. Name it `papillon-xule`. Choose **Public**. Do **not** tick "Add a README" or any other file. Click **Create repository**.

2. In a terminal, in the project folder (the one that holds `backend`, `frontend`, `docs`, `render.yaml`):

   ```bash
   git init -b main
   git add .
   git status --short
   ```

   Read the list before going on. It must **not** contain:
   - any `.env` file
   - `node_modules`, `storage`, `dist`, `.nuxt`, or `.output` folders

   These are already excluded by `.gitignore`. If one of them shows up, stop and ask.

3. Check the files that the API build and the site need are in the list:

   ```bash
   git ls-files | grep -E "backend/Dockerfile|backend/.dockerignore|backend/package-lock.json|backend/src/main.ts|render.yaml|docs/index.html"
   ```

   You should see all six lines. Note: this check runs on the files git has staged, so run it after `git add .` and before the commit.

4. Commit and push:

   ```bash
   git commit -m "Papillon Xule: first version"
   git remote add origin https://github.com/<user>/papillon-xule.git
   git push -u origin main
   ```

   GitHub asks you to sign in the first time. Use your GitHub login or a personal access token.

---

## Step 3: Turn on GitHub Pages

1. On the repository page, open **Settings > Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Set **Branch** to **main** and the folder to **/docs**. Click **Save**.
4. Wait 1 to 2 minutes, then refresh. The page shows your address:

   `https://<user>.github.io/papillon-xule/`

Keep this address. You will type it into Render in Step 4.

A **github-pages** entry under Deployments that says "in progress" while this runs is normal.

---

## Step 4: Deploy the API and database on Render

1. On render.com, click **New > Blueprint**.
2. Choose the **papillon-xule** repository and connect it when asked.
3. Render reads `render.yaml` and lists two things to create: **papillon-db** (database) and **papillon-api** (the API). Render asks for four values. Fill them in exactly:

   | Value | What to enter |
   |---|---|
   | `CORS_ORIGIN` | `https://<user>.github.io` (scheme and host only, **no** `/papillon-xule` and no trailing `/`) |
   | `APP_URL` | `https://<user>.github.io/papillon-xule/` (with the trailing `/`) |
   | `PLATFORM_ADMIN_EMAIL` | Your email. This is the application admin sign-in. |
   | `PLATFORM_ADMIN_PASSWORD` | A password of **at least 12 characters**. Save it in a password manager. |

4. Click **Apply** (or **Deploy**).
5. Wait for both to finish. **papillon-db** shows *Available* and **papillon-api** shows *Live*. This takes 5 to 10 minutes the first time.
6. Open the **papillon-api** page and copy its address. Render adds a suffix when the plain name is already taken somewhere else. For this project the address is `https://papillon-api-ed77.onrender.com`. Use the address Render shows you, whatever it is.

Test the API. In a browser, open `<your-api-address>/api/auth/me`, for example `https://papillon-api-ed77.onrender.com/api/auth/me`. A short message saying you must sign in (status 401) means the API is up.

**If papillon-api shows failed (red):** go to Troubleshooting, first item.

---

## Step 5: Point the app at the API (only if the address differs)

The app file expects `https://papillon-api-ed77.onrender.com/api`. If Step 4 gave you a different address, rebuild the file with it, then push:

```bash
cd frontend
PAPILLON_API_BASE=https://<your-api-address>.onrender.com/api npm run build:single
cd ..
git add docs/index.html
git commit -m "Point the app at the API"
git push
```

GitHub Pages republishes in 1 to 2 minutes. If the address is the default, skip this step.

---

## Step 6: Register your first school

1. Open the application admin sign-in: `https://<user>.github.io/papillon-xule/#/platform/login`
2. Sign in with the **PLATFORM_ADMIN_EMAIL** and **PLATFORM_ADMIN_PASSWORD** you entered in Step 4.
3. Click **Register a school** and fill in the school name and the head teacher's name and email. Add the WhatsApp number if you have it. Then set the **subscription**: the amount the school pays each cycle in shillings, the billing cycle (monthly, every 3 months, or yearly), and the day it starts. The first invoice falls due that day. Click **Register school**.
4. A window opens with the **sign-in message** for the head teacher. It holds the sign-in address, the email, the temporary password and the school's staff sign-up code. Send it in one of three ways:
   - **WhatsApp**: opens WhatsApp to the head teacher's number with the message ready.
   - **Email**: opens your email app with the message ready.
   - **Copy message**: paste it wherever you need.
5. Click **I have sent it**.

**The temporary password is shown only in that window.** If you close it before sending, click **New admin password** on the school's card. That makes a new one and ends the old one.

The head teacher then:

1. Opens `https://<user>.github.io/papillon-xule/`
2. Signs in with the email and the temporary password.
3. Is asked to choose their own password, and does so.
4. Gives the **staff sign-up code** to staff who need accounts. Staff sign up with it, and the head teacher approves them under **Settings > People and access**.

---

## Step 7: Check it on a phone

Open `https://<user>.github.io/papillon-xule/` on a phone and sign in. The first visit can be slow, because Render's free service sleeps when idle and takes about a minute to wake.

---

## Before you use it for real school data

- **Do not run the demo seed** (`npm run seed`) on the Render database. It creates demo accounts that share one password. The seed also refuses to run while `NODE_ENV` is `production`, unless `ALLOW_DEMO_SEED=yes` is set on purpose.
- **Password reset codes are not sent yet.** Until you connect a real SMS and email provider, codes go to the Render logs only. Users who forget a password cannot reset it themselves. The application admin can give a head teacher a new temporary password (**New admin password**).
- **Database changes**: the API creates and changes tables automatically (`DB_SYNC=true`). Migrations are not built yet. Do not change the database structure by hand.
- **Free plans**: Render's free web service sleeps when idle. Uploaded receipts are lost when it restarts, unless you add a persistent disk. Render's free database has a time limit; check Render's current terms before you rely on it for real data.
- **Subscriptions**: if an invoice is still unpaid 30 days after it falls due, the school's printing and exports pause (marks and fees keep working). Record each payment on the school's page with its method and reference. Clearing the balance restores printing straight away. See the README for the full rules.
- **The test file is not for GitHub or for schools.** `papillon-xule-test.html` holds demo accounts with a known password. Keep it on your computer only. The file in `docs/` has none of them.
- **Change the application admin password** in Render: **papillon-api > Environment > PLATFORM_ADMIN_PASSWORD**, then save. Render restarts the API, and the new password works from then on.

---

## Troubleshooting

**papillon-api failed to deploy (red)**

1. On Render, open **papillon-api > Logs** (or the failed deploy under **Events**).
2. Copy the **first error** and the last 30 lines, and send them. Nothing here can see Render's logs, so this is the fastest way to a fix.
3. Before you send, check on GitHub that the repository contains `backend/Dockerfile`, `backend/package-lock.json`, `backend/src/main.ts` and `render.yaml`. If any is missing, push again with Git (Step 2); do not use the website upload.
4. Check the four values in Step 4 are filled in on papillon-api > Environment.

**The app says "Failed to fetch" or shows nothing when you sign in**

- The API is asleep or not running. Wait a minute and try again. Check the API address with the test in Step 4.
- `CORS_ORIGIN` does not match the site address exactly. It must be `https://<user>.github.io`, with no path and no trailing slash. Correct it on papillon-api > Environment, and save.

**Application admin sign-in says the email or password is not right**

- Check `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD` on papillon-api > Environment. They are applied every time the API starts, so if you change them, save, and sign in with the new values after the redeploy.

**The head teacher is sent to "Change password" and wonders why**

- That is intended. A temporary password must be changed before the rest of the app opens.

**WhatsApp opens without the head teacher's number**

- No WhatsApp number was entered when the school was registered, so WhatsApp asks you to choose the contact. Choose the head teacher, or click **Copy message** and send it yourself.
- Numbers are read as Ugandan numbers. Enter them with the country code (`+256 …`) or as the local form (`07…`) when you register the school.

**The sign-in details went to the wrong person**

- Click **New admin password** on the school's card. The old password stops working at once. A session already open stays signed in until it expires (up to 8 hours).

---

## Checklist

- [ ] `npm run build:single` wrote `docs/index.html`
- [ ] Repository is public, and contains the six files listed in Step 2
- [ ] GitHub Pages is on: branch `main`, folder `/docs`
- [ ] Render: papillon-db is *Available*, papillon-api is *Live*
- [ ] Render environment: CORS_ORIGIN, APP_URL, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD filled in
- [ ] `https://papillon-api-ed77.onrender.com/api/auth/me` answers (status 401)
- [ ] You can sign in at `#/platform/login` and register a school
- [ ] Each school has its subscription set (amount, cycle, start day), and its first invoice shows on the school's page
- [ ] The head teacher's sign-in message is sent, and the head teacher has chosen a password
- [ ] The app opens and signs in on a phone
