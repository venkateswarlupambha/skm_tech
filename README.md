# SKM TECH PVT LTD — Employee Management System

A full-stack, database-backed, role-secured Employee Management Web Application with separate **Admin Portal** and **Employee Portal**.

## Technology Stack

- **Backend**: Node.js (`v24+`), Express, TypeScript, Zod validation, Helmet, Cookie Sessions
- **Database**: PostgreSQL (hosted on Supabase) via `pg`, with foreign keys and 43 normalized tables (schema auto-created/migrated on server start)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **File Processing & Reporting**: Private disk storage (`multer` 2.x), Excel/CSV parsing & export (`exceljs`), PDF report export (`pdfkit`)
- **Testing**: Vitest + Supertest

## Security Highlights

- **Authentication**: Username/email + password only (no OTP, no SMS, no self-registration, no public password reset).
- **Password Hashing**: `crypto.scryptSync` with per-user 16-byte random salt and `timingSafeEqual`.
- **Sessions**: Cryptographic 32-byte tokens stored as SHA-256 hashes in the `sessions` table, issued in `HttpOnly`, `SameSite=Lax` cookies with idle + absolute expiry and accurate `manual_logout` / `session_expired` / `admin_terminated` tracking.
- **Brute-Force Protection**: Rate limiting on `/api/auth/login` plus configurable per-account failed-attempt lockout.
- **Role-Based Access Control (RBAC)**: `admin`, `manager` (department/direct-report scoped), and `employee` (self-service only), enforced server-side on every endpoint.
- **Private Storage**: Documents, payslips, timesheet imports, attachments, and photos are stored outside the webroot in `storage/` and streamed only after server-side ownership/role verification.

## Modules

Admin portal: Dashboard, Employees, **Hiring** (job openings, drag-and-drop candidate pipeline, interviews, one-click convert to employee, onboarding checklist), Attendance, Login Activity, Calendar & Rota, Timesheets (CSV/Excel import), Leave & Holidays, Tasks, Documents, Payslips, Notifications, Support, Reports, Verification, Audit Logs, Settings.

Employee portal: Dashboard, Profile, Attendance, Rota, Tasks, Leave, Documents, Payslips, Notifications, Support.

## Quick Start

**Prerequisites:** Node.js 24+, a PostgreSQL database (e.g. a free Supabase project), and `pg_dump` for backups (macOS: `brew install libpq`).

1. Copy `.env.example` to `.env`, then set `DATABASE_URL`, strong bootstrap admin credentials, and `APP_ORIGIN`:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Seed the database (creates roles, permissions, default `General Shift`, leave types, document categories, onboarding checklist templates, settings, and initial Admin):
   ```bash
   npm run db:seed
   ```
4. Run in development mode (API on `:4000`, Vite UI on `:5173`):
   ```bash
   npm run dev
   ```
5. Build and run in production mode (single server on `:4000` serving API + compiled UI):
   ```bash
   npm run build
   npm start
   ```
6. Run automated test suite (uses `TEST_DATABASE_URL`, or `DATABASE_URL`; every suite runs in a temporary schema that is dropped afterwards, so real data is never touched):
   ```bash
   npm test
   ```
7. Create a database backup (writes a `pg_dump` custom-format file to `backups/`; restore with `pg_restore`):
   ```bash
   npm run db:backup
   ```

## Troubleshooting

- **`getaddrinfo ENOTFOUND db.<id>.supabase.co`** — the Supabase project is paused (free tier pauses after inactivity) or deleted. Restore it in the Supabase dashboard, or update `DATABASE_URL`.
- **`pg_dump not found`** — install it (`brew install libpq`) or set `PG_DUMP_PATH` in `.env`.

## Default Bootstrap Login (Fresh Seed Only)

- **Username**: `admin1` (or `SEED_ADMIN_USERNAME` from `.env`)
- **Password**: `Admin@123456` (or `SEED_ADMIN_PASSWORD` from `.env`) — change immediately after first sign-in.
