# SKM TECH PVT LTD — Employee Management System

A full-stack, database-backed, role-secured Employee Management Web Application with separate **Admin Portal** and **Employee Portal**.

## Technology Stack

- **Backend**: Node.js (`v24+`), Express, TypeScript, Zod validation, Helmet, Cookie Sessions
- **Database**: SQLite via Node built-in `node:sqlite` (`DatabaseSync`) with WAL mode, foreign keys, and 39 normalized tables
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **File Processing & Reporting**: Private disk storage (`multer` 2.x), Excel/CSV parsing & export (`exceljs`), PDF report export (`pdfkit`)
- **Testing**: Vitest + Supertest

## Security Highlights

- **Authentication**: Username/email + password only (no OTP, no SMS, no self-registration, no public password reset).
- **Password Hashing**: `crypto.scryptSync` with per-user 16-byte random salt and `timingSafeEqual`.
- **Sessions**: Cryptographic 32-byte tokens stored as SHA-256 hashes in SQLite `sessions`, issued in `HttpOnly`, `SameSite=Lax` cookies with idle + absolute expiry and accurate `manual_logout` / `session_expired` / `admin_terminated` tracking.
- **Brute-Force Protection**: Rate limiting on `/api/auth/login` plus configurable per-account failed-attempt lockout.
- **Role-Based Access Control (RBAC)**: `super_admin`, `admin`, `manager` (department/direct-report scoped), and `employee` (self-service only), enforced server-side on every endpoint.
- **Private Storage**: Documents, payslips, timesheet imports, attachments, and photos are stored outside the webroot in `storage/` and streamed only after server-side ownership/role verification.

## Quick Start

1. Copy `.env.example` to `.env` and set strong bootstrap credentials & `APP_ORIGIN`:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Seed the database (creates roles, permissions, default `General Shift`, leave types, document categories, onboarding checklist templates, settings, and initial Super Admin):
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
6. Run automated test suite:
   ```bash
   npm test
   ```
7. Create an atomic database backup:
   ```bash
   npm run db:backup
   ```

## Default Bootstrap Login (Fresh Seed Only)

- **Username**: `superadmin` (or `SEED_SUPER_ADMIN_USERNAME` from `.env`)
- **Password**: `ChangeMe@SKM2026!` (or `SEED_SUPER_ADMIN_PASSWORD` from `.env`) — change immediately after first sign-in.
