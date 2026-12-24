# Employee Management System (SKM TECH)

A full-stack, role-secured Employee Management web app with separate **Admin**
and **Employee** portals, built UK-first (GBP, DD/MM/YYYY, Europe/London,
UK bank holidays, right-to-work fields) and brandable per company
(name, logo, brand colour in **Settings**).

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
- **Reminders**: one click sends right-to-work/visa/passport, document-expiry
  and probation-end reminders (90/30/7-day windows, deduplicated, emailed
  when SMTP is configured, otherwise prepared for copy-and-send) plus in-app
  notifications.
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
- RBAC (`admin` / `manager` department-scoped / `employee` self-service) is
  enforced server-side; managers cannot see NI/passport/share-code fields or
  payslips; audit logs redact secrets and identity numbers.
- Documents/payslips are never public: Supabase bucket is private and files
  are streamed only after auth/role/ownership checks.

## Roadmap direction

Multi-company SaaS (owner sign-up, per-company tenancy with row-level
security), candidate/interview pipeline, historical-data import wizard,
e-signature for contracts, and optional 2FA. Payroll calculation/HMRC RTI
is intentionally out of scope — payslips are uploaded and published.
