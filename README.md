# TerraIQ – rental management for Dharti Agri Rentals

TerraIQ covers a farm-machinery rental business from a farmer's first call to the last payment after harvest. It works in English and हिंदी.

| Who | Where | What they do |
|---|---|---|
| Owner | `/app/dashboard` (desktop) | Dashboard, reports and CSV, finance (payroll, loans and EMIs, subsidy), masters, settings, audit log |
| Staff | `/app/requests` (desktop) | Requests (call, missed call, voice note), queue, board, bookings, farmers, tools, billing, dues, diesel, maintenance, outbox |
| Operator | `/op` (phone, Hindi first) | Today's jobs, hour meter start and end, field photo, farmer OTP, diesel fill, breakdown |
| Mechanic | `/mech` (phone, Hindi first) | Breakdown alerts, service due by engine hours, work log, spare parts |
| Farmer (no login) | `/s/<token>` (the link in every SMS) | Bookings, place in the queue, work done, bills (PDF) and dues |

**Stack**
- **Backend** (`terraiq_backend`): FastAPI, SQLAlchemy 2 async and asyncpg, Alembic, Postgres 18 (Neon) with `btree_gist` exclusion constraints.
- **Integrations**: Groq (Whisper and an LLM), Brevo (email), Fast2SMS, Cloudinary, ReportLab.
- **Frontend** (`terraiq_frontend`): React 19, TypeScript and Vite, Tailwind v4, TanStack Router and Query, Recharts, react-hook-form and zod, i18next.

---

## 1. Run it locally (Windows PowerShell)

You need Python 3.11+ and Node 20+. Nothing is installed globally. Run every command from the folder you cloned the repo into.

> **Status: work in progress (about 75 % done).** The backend lint, the backend import check and the frontend build all pass.
>
> **New on the team?** `.env` files are never committed. Ask a teammate for the real `terraiq_backend/.env` values (over chat, not in git), or use your own Neon database and API keys. If you share the team's Neon database, **do not** run `seed --reset` or `seed --wipe`: they wipe everyone's data. On a database that is already migrated and seeded, `alembic upgrade head` and plain `seed` change nothing, so they are safe to run.

```powershell
# Backend
cd terraiq_backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -q -r requirements.txt
Copy-Item .env.example .env        # first time only, then fill in the values
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.scripts.seed          # demo data (needs SEED_DEMO_PASSWORD)
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

```powershell
# Frontend (second terminal)
cd terraiq_frontend
npm install --silent
Copy-Item .env.example .env.local  # VITE_API_URL=http://localhost:8000
npm run dev                        # http://localhost:5173
```

### Environment (`terraiq_backend/.env`; see `.env.example`)

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon connection string. `sslmode` and `channel_binding` are converted for asyncpg automatically. |
| `JWT_SECRET`, `CRON_SECRET` | Long random strings |
| `FRONTEND_URL` | Used for CORS and for the farmer link in SMS (`<FRONTEND_URL>/s/<token>`) |
| `SEED_DEMO_PASSWORD` | Password for every demo user (8+ characters) |
| `GROQ_API_KEY`, `GROQ_MODEL` | Voice notes: whisper-large-v3 transcribes, then `GROQ_MODEL` extracts the booking details |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | Email (bills, daily owner summary, alerts). The sender must be verified in Brevo. |
| `FAST2SMS_API_KEY`, `SMS_MODE` | `demo` stores SMS in the outbox without sending; `live` sends through Fast2SMS (route `q`, unicode for Hindi) |
| `CLOUDINARY_*` | Photos, voice notes and subsidy documents (folders `terraiq/...`) |
| `DNS_FALLBACK` | `1` only on a dev machine whose DNS cannot resolve `*.neon.tech`. Keep it `0` in production. |

### Seed script

- `python -m app.scripts.seed`: seeds once. If the database is already seeded or has other data, it does nothing.
- `python -m app.scripts.seed --reset`: wipes **all** data, then seeds again.
- `python -m app.scripts.seed --wipe`: wipes all data and stops. Run this before going live with real farmers.

The seed creates:
- 15 villages, each with its own bigha factor, and 3 seasons.
- The rates from the brief, plus 3 farmer groups with agreed discounts.
- Users: 1 owner, 2 staff, 10 operators and 2 mechanics. Two operators are away sowing their own fields.
- The full fleet: 8 tractors, 5 seed drills, 2 harvesters (H-01 is 80 engine hours past its service; its spare belt is out of stock) and 2 straw reapers.
- 17 small tools, including late and damaged returns.
- 80 farmers with fields stored in acres.
- About 2 months of confirmed work with bills, payments, a pay-after-mandi promise and a broken promise.
- An open queue, missed calls, a sarpanch group booking, a suspicious diesel fill, loans with EMIs and the 40 % harvester subsidy claim.

All seeded phone numbers are fictitious. While seeded data exists, the `demo_data` setting forces every SMS into demo mode, even with `SMS_MODE=live`.

### Checks

```powershell
cd terraiq_backend
.\.venv\Scripts\python.exe -m pytest -q          # integration tests on Neon; each test is rolled back
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m app.scripts.smoke  # end-to-end test against the running server, including the double-booking race
cd ..\terraiq_frontend
npm run typecheck; npm run check:i18n; npm run build
```

---

## 2. Accounts and signing in

On the sign-in screen, pick your role first (**Staff**, **Operator**, **Mechanic** or **Owner**), then enter your phone number or email and your password. The role must be the account's own; a wrong pick gets "This account is not registered for the role you picked". The screen remembers the last role used on that device.

| Role | Opens | Starts in |
|---|---|---|
| Owner | `/app/dashboard` | English |
| Staff | `/app/requests` | English |
| Operator | `/op` | Hindi |
| Mechanic | `/mech` | Hindi |

Every screen has an English / हिंदी switch, and the choice is saved for the user.

**Real accounts.** Put the people in `terraiq_backend/accounts.local.json`. Every `*.local.json` file is git-ignored, so passwords never reach the repo. The script's docstring shows the format. Then run:

```powershell
cd terraiq_backend
.\.venv\Scripts\python.exe -m app.scripts.create_accounts accounts.local.json --disable-demo
.\.venv\Scripts\python.exe -m app.scripts.account_tour accounts.local.json --base http://localhost:8000   # optional
```

- `create_accounts` creates or updates each account and switches it on.
- `--disable-demo` switches off every seeded `@terraiq.demo` login. The logins are kept, not deleted, because the seeded history points at them. It refuses to run unless a real owner account exists.
- `account_tour` runs one job through every role with your accounts. Each record it writes is tagged `[Walkthrough]`.

New people can also use **Create account** on the sign-in screen. The owner switches them on in Masters → Users. For an empty database, `python -m app.scripts.create_owner` creates the first owner.

---

## 3. Five-minute demo script

1. **Calls before the monsoon (1 min).** Log in as staff and open Requests.
   - Add a phone request for an existing farmer: the field is picked, not retyped, and 12 bigha shows as acres.
   - Record or upload a Hindi voice note. It is transcribed and the form fills itself.
   - Log a missed call. It appears in "Call back" and is never lost.
   - Open Outbox → Farmer's phone to see the Hindi SMS the farmer got.
2. **After the 100 mm rain (1 min).**
   - In Queue, the fair first-in-first-out order is visible.
   - Schedule the top request. The suggested slot includes travel time between villages and skips the two operators who are away.
   - Try to book the 3rd request first: 409 "queue jump". Only the owner can override, with a reason, and the override is audited.
   - Book the sarpanch group at the group rate.
   - Board shows each machine and operator by day. In Bookings, the rain button moves a whole day and informs the farmers.
3. **Stuck in the black soil (1 min).**
   - On a phone, pick **Operator** on the sign-in screen, log in as an operator and open today's job.
   - Enter the start meter. Then enter the end meter, area, 60 stuck minutes and a field photo.
   - The bill shows meter hours minus stuck time. The farmer's OTP confirms it (in demo mode, read it in Outbox).
   - Add a diesel fill. Then, as staff, open Diesel: T-02's fill above 1.3× its average is flagged.
4. **Whitefly and the wheat harvest (1 min).**
   - Tools: check a sprayer in 3 days late with damage. The settlement shows rent, late days separately, damage from the ₹1,000 deposit and the refund.
   - As operator, report a breakdown on H-01. The mechanic is alerted at once and the waiting farmers are marked delayed and sent an SMS.
   - As mechanic, open Service due: H-01 is 80 hours over and the belt is out of stock. Log the repair.
   - Confirming a harvest job creates a straw-reaper suggestion.
5. **The owner, after the wheat is sold (1 min).**
   - As staff, open Billing → "Bill everyone": TIQ-YYYY-NNNNN bills with every job, acre and hour, GST exempt, and a PDF.
   - Take cash or UPI. Note a "pay after mandi" promise.
   - As owner, the Dashboard shows today, this week and this season: income, running cost and profit, use per machine, idle machines, dues by village, EMIs and subsidy.
   - Reports: export CSV or print.
   - Finance: run payroll from meter hours, pay an EMI, move the subsidy claim forward.
   - Settings: "Run daily jobs now" sends dues reminders every 7 days and overdue-tool SMS, and flags broken promises.
   - Open the farmer link `/s/<token>` (in Farmers, or in any SMS): bookings, queue place, bills and dues, in Hindi.

---

## 4. Deploy

### Database (Neon)
Create the `terraiq_db` database. Then, from your machine, with `DATABASE_URL` pointing at it:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
```

The first migration enables `btree_gist`.

### API on FastAPI Cloud
Install the CLI inside the venv, not globally:

```powershell
cd terraiq_backend
.\.venv\Scripts\python.exe -m pip install -q fastapi-cloud-cli
.\.venv\Scripts\fastapi.exe login
.\.venv\Scripts\fastapi.exe deploy        # entry point: [tool.fastapi] in pyproject.toml → app.main:app
```

- Dependencies and the Python version (3.13) come from `pyproject.toml`. Keep `requirements.txt` in step with it for local installs.
- `.fastapicloudignore` keeps `.env`, `.venv` and `tests/` out of the upload.
- If you deploy from a Git repository instead of the CLI, set **Root Directory** to `terraiq_backend`.

In the FastAPI Cloud dashboard (App → Environment Variables), set every variable from `.env.example`, marking the keys as **Secret**:
- `ENV=prod`, `DNS_FALLBACK=0`, `DB_WS_TUNNEL=0`
- `FRONTEND_URL` = your Vercel URL, e.g. `https://terraiq.vercel.app` (no trailing slash)
- `JWT_SECRET`, `CRON_SECRET`: 32+ random characters each
- optional `CORS_ORIGINS` (a custom domain) and `CORS_ORIGIN_REGEX` (Vercel preview URLs)
- `SMS_MODE=live` only after `seed --wipe`

With `ENV=prod` the API refuses to start on placeholder secrets, a `localhost` `FRONTEND_URL` or the dev-only network switches. If a deploy fails at start-up, the log names the variable to fix.

Check `https://<api>/health` → `{"status":"ok","db":"ok"}`.

### Web app on Vercel
- Import the repo and set **Root directory** `terraiq_frontend`. `vercel.json` sets the framework (Vite), `npm run build` and `dist`.
- Environment variable: `VITE_API_URL=https://<your-api>`, with no trailing slash. The build stops with a clear message if it is missing.
- `vercel.json` rewrites every path to `index.html`, so `/s/<token>` and the other deep links work. It also caches `/assets` for a year and adds basic security headers.
- Google sign-in (optional): add the four `VITE_FIREBASE_*` variables, set `FIREBASE_PROJECT_ID` on the API, and add the Vercel domain under Firebase → Authentication → Settings → Authorized domains.
- After the first deploy, put the final Vercel URL in the API's `FRONTEND_URL` and redeploy the API, or every call is blocked by CORS.

### Daily jobs on cron-job.org
Create a job with these settings:
- **URL**: `https://<your-api>/api/v1/cron/daily`
- **Method**: `POST`
- **Header**: `X-Cron-Secret: <CRON_SECRET>`
- **Schedule**: every day at 07:00 Asia/Kolkata

The endpoint is idempotent per IST day (`cron_runs` table), so retries never send reminders twice. The owner can also run it from Settings.

The daily job does the following:
- Dues reminders, every N days until paid, paused while a payment promise is still ahead.
- Overdue-tool SMS.
- Marks broken promises.
- Service-due, low-stock and EMI alerts.
- The owner's summary email.
- Sends everything queued.

---

## 5. Assumptions

1. **Straw reaper** costs ₹1,000/acre. It is a tractor-pulled implement, so a booking ties up a tractor, the reaper and an operator. Every confirmed harvest creates a straw-reaper suggestion in the queue and sends the farmer an SMS.
2. **Bigha factors** are set per village (the seed values are demo values). A field is stored once in acres, and the original bigha value is kept for reference.
3. **Travel time** = haversine distance ÷ 25 km/h, rounded up to 5 minutes, with a 10-minute minimum. Per-route overrides are in Settings. A machine travels from its previous job's village that day, otherwise from the depot.
4. **Fair queue.** Requests are served first-in-first-out per service, by `queue_key`. Booking a later request while an earlier one for the same service, wanting the same day or any day, is still open returns 409 `queue_jump`. Only the owner can override it, with a reason, and the override is audited. Editing a request keeps its place.
5. **Double booking** is prevented in the database by gist exclusion constraints on the machine, implement and operator time ranges (travel included). A clash returns 409 with a suggested slot.
6. **Billing.**
   - Hourly jobs bill meter hours minus stuck time, unless the "charge stuck time" setting is on. Per-acre jobs bill the area covered.
   - An area more than 15 % different from the field is flagged.
   - The group discount comes from the group booking, otherwise from the farmer's group.
   - GST is 0, because machine hire for farming is exempt.
   - The PDF bill is in English and shows "Rs".
7. **OTP confirmation.** The OTP is 4 digits. Only an HMAC hash is stored. It expires after 10 minutes and allows 5 attempts and at most 6 sends. Staff can confirm on the farmer's behalf only with a written reason, which is audited.
8. **Small tools.** Rent and late days are billed on the invoice. The ₹1,000 deposit covers damage only; damage above the deposit goes on the bill and the rest of the deposit is refunded.
9. **Service schedule** is by engine hours: "due" at 100 % of the interval, "due soon" at 90 %. Booking a machine that is overdue for service needs the owner and a reason.
10. **Diesel.** A fill is flagged when its litres per hour exceed 1.3× that machine's average. The factor is a setting.
11. **Payroll** = meter hours of farmer-confirmed jobs × the operator's hourly rate. Payroll periods cannot overlap.
12. **EMIs** use the standard reducing-balance formula, with one instalment per month from the loan date. The subsidy claim amount is cost × subsidy % (40 % by default).
13. **Group bookings.** A member without a phone uses the group leader's phone for SMS.
14. **Rate limiting** (login, OTP and the public page) is in-process, per server instance.
15. **DNS fallback** (`DNS_FALLBACK=1`) resolves Neon through DNS-over-HTTPS on networks whose DNS fails. It is for development only.
16. **Running cost** on the dashboard = diesel + operator wages + repairs and service + EMIs due in the period. Machine use = booked hours ÷ working hours (06:00–19:00 by default).
17. **Language.** Owner and staff default to English; operators and mechanics default to Hindi. The choice is saved per user and in the browser. Farmer SMS go in the farmer's language (Hindi by default). Error messages always carry both languages. The PDF bill and report/CSV column headers are in English, so they open cleanly in Excel and print anywhere.
