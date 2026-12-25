# Teamware — People management, made simple

**Teamware** is a multi-company employee-management SaaS for UK companies:
one login and one role-based workspace for owners, admins, managers and
employees (no portal switching), built UK-first (GBP, DD/MM/YYYY,
Europe/London, UK bank holidays, right-to-work fields). Each customer
company keeps its own name, logo and brand colour inside its workspace
(**Settings**); Teamware is the product brand.

> **Logo:** original Teamware mark (three people in an indigo-to-blue tile)
> in `client/public/logo.svg` (also `favicon.svg`, `logo-wordmark.svg`,
> `logo-wordmark-dark.svg`); React component in
> `client/src/components/TeamwareLogo.tsx`. Customer company branding still
> overrides inside each workspace.
>
> **Before public launch — trademark/domain checks are essential:** the
> Teamware name is already in use by other companies/products elsewhere.
> Before trading under it, run proper UK trademark checks (UK IPO),
> domain checks and Companies House name checks, and take legal advice if
> there is any overlap in software/HR services. Do not assume the name is
> available just because a domain can be registered.

## What it does

- **People**: employee records with a 15-tab 360° view (profile, employment,
  attendance, rota, timesheets, leave, tasks, documents, payslips, support,
  verification, chronological **timeline**, full activity history),
  departments, managers, lifecycle (activate / suspend / terminate / archive
  / rehire), probation end dates.
- **Hiring & onboarding**: job openings and a **candidate pipeline**
  (applied → screening → interview → offer → hired), interview scheduling
  with emailed invitations, feedback/ratings/notes trail, one-click
  **convert candidate → employee** (record + login account + secure invite
  link + onboarding checklist + optional offer letter). Branded
  **offer-letter PDF** generation, saved to the employee's documents.
- **Historical import**: bulk **CSV import with dry-run preview** and a
  row-by-row error report (UK DD/MM/YYYY dates, backdated joiners/leavers
  from years ago, manager links, optional login accounts activated by
  invite link). Downloadable template in **Import History Data**.
- **Accounts & invites**: admins email a secure, expiring, single-use
  **invite link** — the employee sets their own password (no plain-text
  passwords). Resend/revoke invites, forgot-password by emailed reset link,
  admin password reset, disable accounts, login activity + audit logs.
- **Approvals Centre**: leave, document verification, attendance corrections,
  shift swaps, support, overdue tasks, onboarding, right-to-work/visa/
  passport expiries (next 90 days), probation ending soon and upcoming
  interviews in one place — with **inline Approve/Reject** for leave,
  documents, corrections and swaps.
- **Reminders**: right-to-work/visa/passport, document-expiry and
  probation-end reminders (90/30/7-day windows, deduplicated) plus
  candidate-interview reminders (48h ahead) run **automatically every
  day** (see "Automatic daily reminders" below), with a manual "Run now"
  in the Approvals Centre. Emailed when SMTP is configured (manual runs
  prepare copy-and-send emails otherwise), plus in-app notifications to
  the employee, their line manager and admins.
- **Time**: attendance clock-in/out with breaks, rota/shift planning, swaps,
  timesheet CSV/Excel import, leave with balances, UK bank holidays seeded.
- **Documents**: private document vault with a **folder view by employee →
  year → type**, historical/backdated documents (previous years), search,
  verification workflow with history, expiry dates, and **typed-name
  acceptance** (employee types their full name to accept an offer letter or
  policy; auditable record — not a qualified electronic signature).
- **Payslips**: admin uploads/publishes payslip PDFs (single or bulk,
  auto-matched by employee code); employees view/download their own.
  (Payslip publishing only — no payroll/HMRC calculation.)
- **Comms & insight**: tasks, support tickets, announcements, notifications,
  reports/exports, dashboards, global search.

## Technology stack

- **Backend**: Node.js 24+, Express, TypeScript, Zod, Helmet, cookie sessions
- **Database**: **Postgres on Supabase** (`DATABASE_URL` / `SUPABASE_DB_URL`)
- **File storage**: **Supabase Storage** private bucket when configured,
  local-disk fallback for development (see `.env.example`)
- **Email**: SMTP via Nodemailer (invite/reset links); prepared-email
  fallback for admins when SMTP is not configured
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons
- **Files/reports**: Excel/CSV import & export, PDF generation (offer letters)
- **Testing**: Vitest + Supertest (needs a throwaway Postgres — see below)

## Quick start

1. Create a Supabase project. From the dashboard copy:
   - Database connection string → `DATABASE_URL`
   - Project URL → `SUPABASE_URL`, secret (service-role) key → `SUPABASE_SECRET_KEY`
   - Create a **private** Storage bucket named `employee-documents`
     (the server also tries to create it on startup).
2. Configure the app:
   ```bash
   cp .env.example .env   # then fill in the values above + SEED_ADMIN_PASSWORD
   npm install
   ```
3. Seed (roles, permissions, shifts, leave types, UK bank holidays, document
   categories, onboarding templates, settings, first admin):
   ```bash
   npm run db:seed
   ```
4. Develop (API `:4000`, Vite UI `:5173`):
   ```bash
   npm run dev
   ```
5. Production build (single server on `:4000` serving API + UI):
   ```bash
   npm run build
   npm start
   ```
6. Tests (uses `DATABASE_URL`/`TEST_DATABASE_URL`; each suite creates and
   drops its own schema — point it at a throwaway database, never production):
   ```bash
   npm run typecheck
   npm test
   ```

## First login

The first admin is created from `SEED_ADMIN_USERNAME` / `SEED_ADMIN_EMAIL` /
`SEED_ADMIN_PASSWORD` in `.env` when the database has no users. There is no
default password — set a strong one before first run, then brand the portal
in **Settings** and invite employees from their record page
(**Email Invite Link**).

## Security notes

- Passwords hashed with scrypt + per-user salt; sessions are hashed tokens in
  `HttpOnly` cookies with idle/absolute expiry; login rate-limiting + lockout.
- Invite/reset tokens are stored only as SHA-256 hashes, expire, and are
  single-use; issuing a new link revokes previous ones.
- RBAC (`owner` / `admin` / `manager` department-scoped / `employee`
  self-service) is
  enforced server-side; managers cannot see NI/passport/share-code fields or
  payslips; audit logs redact secrets and identity numbers.
- Documents/payslips are never public: Supabase bucket is private and files
  are streamed only after auth/role/ownership checks.
- **Two-factor authentication (TOTP)**: any user can enable it under
  My space → Account security using Google/Microsoft Authenticator (manual
  setup-key entry, no QR library needed). Sign-in then requires password +
  6-digit code; 8 single-use backup codes are issued (shown once, stored
  hashed). Owners/admins can require 2FA for owners & admins in Settings —
  affected users get a banner until set up and cannot disable it while the
  policy is on. Set `APP_SECRET` (long random value, e.g.
  `openssl rand -hex 32`) in the hosting environment so 2FA secrets are
  encrypted at rest (AES-256-GCM); without it they are stored unencrypted
  (`plain:` prefix) and a database leak would expose them. Keep `APP_SECRET`
  stable — changing it invalidates existing 2FA setups.

## Multi-company SaaS & billing (Phase 3)

Every company is an isolated tenant: tenant-owned tables carry `company_id`
and all API queries (including file downloads, search, reports, approvals,
settings/branding and notifications) are scoped to the signed-in user's
company. Existing single-company data is migrated into a default company
(business plan, unlimited seats, subscription `active`) on startup; the
migration is idempotent. One login account belongs to exactly one company —
`users.email`/`username` stay globally unique, so login needs no company
selector. Roles/permissions are global reference data shared by all
companies. Isolation is enforced in the application layer AND by Postgres
Row-Level Security (see next section) as defence-in-depth.

- **Owner sign-up:** `POST /api/auth/signup {companyName, fullName, email,
  password, brandColor?, employeeCount?}` creates the company with UK
  defaults (departments, leave types, document categories, England & Wales
  bank holidays, settings), an `owner` account + employee record, signs the
  owner in, and starts a **14-day free trial, no card required** (Growth
  plan, or Business if `employeeCount > 100`).
- **Company API (owner/admin; billing actions owner-only):**
  `GET/PATCH /api/company`, `GET /api/company/billing`,
  `POST /api/company/billing/checkout {plan, interval}`,
  `POST /api/company/billing/portal`, `PATCH /api/company/plan` (demo mode
  only), `GET /api/company/export` (JSON, metadata only, no secrets/files),
  `POST /api/company/deactivate {confirmCompanyName}` (owner-only; blocks
  logins, terminates sessions, data retained — no hard delete).
- **Public pricing:** `GET /api/billing/plans` (no auth).

### Pricing (GBP per employee per month)

| Plan | Annual billing | Monthly billing | Employees |
| --- | ---: | ---: | --- |
| Starter | £3.99 | £4.79 | up to 25 |
| Growth | £6.99 | £8.39 | up to 100 |
| Business | £10.99 | £13.19 | unlimited |

Annual billing is charged once a year (rate × 12 × seats); monthly is +20%.
Seat caps are enforced when adding employees (create/import/convert).
`past_due` is a grace period (existing staff keep working); a canceled
subscription or expired trial blocks adding employees but never deletes data
or blocks logins. Plan constants live in `server/src/config/plans.ts`.

### Stripe setup (live billing)

Billing runs in **demo mode** until `STRIPE_SECRET_KEY` is set: checkout and
portal are local, clearly-labelled mocks (`demoMode: true` in API responses)
that activate/cancel subscriptions locally and generate demo invoices — no
payment is taken. To go live:

1. In the Stripe Dashboard create three Products (e.g. "Teamware Starter", "Teamware Growth", "Teamware Business"),
   each with two recurring GBP Prices, per-unit (per-employee) pricing:
   monthly £4.79/£8.39/£13.19 and yearly £47.88/£83.88/£131.88
   (= £3.99/£6.99/£10.99 × 12).
2. Set env vars (see `.env.example`): `STRIPE_SECRET_KEY`,
   `STRIPE_PRICE_STARTER_MONTHLY`, `STRIPE_PRICE_STARTER_ANNUAL`,
   `STRIPE_PRICE_GROWTH_MONTHLY`, `STRIPE_PRICE_GROWTH_ANNUAL`,
   `STRIPE_PRICE_BUSINESS_MONTHLY`, `STRIPE_PRICE_BUSINESS_ANNUAL`, and
   `APP_PUBLIC_URL` (used for Checkout success/cancel and Portal return).
3. Add a webhook endpoint `https://<your-domain>/api/billing/webhook`
   subscribed to `checkout.session.completed`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, `invoice.payment_failed`; put its signing secret in
   `STRIPE_WEBHOOK_SECRET`. Signatures are verified against the raw body and
   events are idempotent.
4. Activate the Customer Portal in Stripe (Settings → Billing → Customer
   portal) so owners can update cards, view invoices and cancel.
5. Test with Stripe test mode keys and card `4242 4242 4242 4242` before
   switching to live keys. Never commit or share secret keys.


## Automatic daily reminders

An in-process scheduler sends each active company's due reminders once a
day — visa/passport/document expiries, probation ends (90/30/7-day
windows, overdue) and candidate interviews in the next 48 hours. Email
goes to the employee (needs SMTP; without it, automatic runs still create
in-app notifications and manual runs prepare copy-and-send emails);
in-app notifications go to the employee, their line manager and
owners/admins. Approvals Centre shows last/next run and a **Run now**
button; Settings can turn daily reminders off per company or change the
lead time (90/60/30/7 days, default 90).

- Schedule: `REMINDER_TIME=07:00` in `REMINDER_TIMEZONE=Europe/London`
  (defaults shown), or pin a UTC hour with `REMINDER_HOUR_UTC=7`.
  `REMINDERS_ENABLED=false` disables the scheduler (manual runs remain).
- Catch-up: if the server was down at the scheduled time, the next
  startup runs that day's reminders (last run >24h ago) — never skipped.
- Multiple instances are safe: a Postgres advisory lock lets one
  instance tick at a time, a per-company daily claim row
  (`reminder_runs`) prevents same-day repeats, and `reminder_log`
  deduplicates each reminder window. No external cron needed.

## Row-Level Security (RLS) & database roles

Tenant isolation is enforced twice: app-layer `company_id` filters, and
Postgres RLS policies on every tenant table (plus `companies` and
`billing_events`), enabled + `FORCE`d idempotently on startup. Policy:

```sql
company_id = NULLIF(current_setting('app.current_company_id', true), '')::bigint
OR current_setting('app.bypass_rls', true) = 'on'
```

- The server sets `app.current_company_id` from the authenticated session on
  **every** query, inside a short transaction using `set_config(..., true)`
  (SET LOCAL), so it is connection-pool safe and can never leak to the next
  request. Unset context matches **nothing** (fail closed).
- Cross-tenant bypass (`app.bypass_rls='on'`) is used only by an explicit
  allowlist, each call site carrying a reason — grep `runWithRlsBypass`:
  session resolution, login, owner signup, invite validate/accept,
  forgot-password, signed-out public branding/logo (default company only),
  Stripe webhook company resolution (writes then run under that company's
  context), migrations, seed, and the daily reminder scheduler listing
  active company ids (each company's reminders then run under that
  company's context). Imports run under the signed-in admin's company
  context. `roles`/`permissions` are readable reference data,
  writable only via bypass.
- **Important:** superusers and `BYPASSRLS` roles ignore RLS even with
  `FORCE`. Supabase's default `postgres` role bypasses, so for real
  enforcement the app must connect as a dedicated **non-owner** role:

```sql
-- Run once in Supabase SQL editor (choose a strong password; store it only
-- in your hosting env vars, never in chat/git):
CREATE ROLE skm_app LOGIN PASSWORD '<strong-password>' NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO skm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO skm_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO skm_app;
-- Future tables created by migrations:
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO skm_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO skm_app;
```

  Then set two connection strings in hosting env:
  `DATABASE_URL` = `skm_app` role (runtime; via Supabase pooler use
  username `skm_app.<project-ref>`), and `MIGRATION_DATABASE_URL` = the
  existing owner/`postgres` string (used only for startup migrations, seed
  and `npm run db:backup`). Startup logs an `[RLS WARNING]` if the runtime
  role would bypass policies.
- **Safe rollout on the existing deployment:** deploy this code first with
  the current `DATABASE_URL` (policies are created; app keeps working —
  warning logged). Then create `skm_app`, set `MIGRATION_DATABASE_URL` to
  the old string and `DATABASE_URL` to the `skm_app` string, restart, and
  confirm no `[RLS WARNING]` and that login/dashboard work. Rollback is just
  swapping `DATABASE_URL` back. Tests prove enforcement with a real
  non-owner role (`server/tests/phase5-rls.test.ts`): raw SQL under company
  A cannot read/update/delete/insert company B rows, and unset context sees
  nothing.

## Help Centre & guided tour (Phase 4)

In-app documentation at `/help` (sidebar, topbar, profile menu, landing
footer): 27 searchable, categorised, role-aware guides covering every
feature end-to-end in plain English (`client/src/help/guides.ts` — structured
data, easy to extend). A first-login guided tour spotlights the real UI
(search, approvals, people, hiring, My space, help), is stored per user
(`users.tour_completed_at`) so it shows once, and can be replayed anytime
from Help or the profile menu. Visa/passport/probation expiries are shown
colour-coded on the admin dashboard (overdue / ≤30 / ≤90 days) and in each
employee's My space.

## Settings Centre & dark mode (Phase 11)

- **Feature toggles** (owner/admin, Settings Centre): hiring, attendance, rota,
  timesheets, leave, tasks, documents, payslips, support, announcements,
  reports, guided tour and Help Centre can each be turned off per company.
  Off = hidden from navigation for all roles, friendly “turned off” page on
  direct links, and `403 { code: 'feature_disabled' }` from that module's API.
  Data is preserved; defaults are all on. Daily reminders and the admin-2FA
  requirement are toggles on the same page. Dashboard, People, My space,
  billing, settings and account security cannot be turned off.
- **Dark / light / system theme**: topbar moon/sun button, landing header, or
  My space → My settings. Stored in localStorage (applied before first paint)
  and on the user record (`theme_preference`) so it follows the user across
  devices. System follows `prefers-color-scheme`.
- **Personal notifications**: in-app and email toggles under My settings
  (`notify_in_app` / `notify_email`); security emails are always sent.

## Customer support centre & error visibility (Phase 5)

- **Two-level routing**: employees/managers message their **own company
  owner/admin** (internal Support inbox, "Message your company admin");
  only company **owners/admins** contact the Teamware product team
  (`/contact-support`, Help menu). Employee tickets never reach the
  platform console unless the owner/admin escalates them (below).
- **Contact support** (owners/admins): message the Teamware product team — subject, category, priority,
  description and an optional screenshot/file (image/PDF/text, max 5 MB).
  Company, user, role, page URL, browser and app version are captured
  automatically. Customers see only their own company's tickets, with
  statuses Open / In progress / Waiting on you / Resolved / Closed; replying
  to a resolved ticket reopens it.
- **Escalation**: from the company Support inbox, an owner/admin can
  escalate an employee ticket to Teamware support when it is an app issue;
  the visible conversation (never internal notes) is copied to a linked
  platform ticket.
- **Platform support console** (`/platform/support`): for the product owner
  only. Access is controlled by the `PLATFORM_ADMIN_EMAILS` environment
  variable (comma-separated allowlist of signed-in account emails; unset =
  nobody). It lists every company's tickets with status/priority/company/
  search filters, full threads, internal notes (never visible to customers),
  replies (in-app notification + email to the customer), status/priority
  changes, a company snapshot (plan, seats, trial/subscription, join date)
  and first-response/resolution timestamps. This is cross-tenant by design:
  routes check the allowlist first, then use an explicit audited RLS bypass;
  every view, reply, note and status change is audit-logged. Company owners
  who are not on the allowlist cannot access it or other companies' tickets.
- **Error visibility**: client render crashes (error boundary) and server
  500s are recorded deduplicated (message scrubbed, stack stored as hash +
  short sample, no payloads/secrets) and shown in the console's Errors tab
  with company, page, count and last-seen time. Optional future: forward to
  Sentry when a `SENTRY_DSN` is configured.

Setup: set `PLATFORM_ADMIN_EMAILS=you@example.co.uk` in the hosting
environment (never commit it), restart, sign in with that account, and use
"Support console (owner)" in the Help menu. New customer tickets also email
the allowlisted addresses when SMTP is configured.

## Roadmap direction

E-signature for contracts; SSO (2FA/TOTP is implemented — see Security notes).
Payroll calculation/HMRC RTI is intentionally out of scope — payslips are
uploaded and published.
