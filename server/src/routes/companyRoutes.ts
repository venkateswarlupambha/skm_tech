import { Router } from 'express';
import { z } from 'zod';
import { DB } from '../db/database.js';
import { nowIso } from '../config/timezone.js';
import { requireAuth, requireOwner, requireStrictAdmin } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { PLANS, companyToApi, countEmployees, getCompanyById } from '../services/companyService.js';
import { getAllSettings, updateSettings } from '../services/settingsService.js';
import { AppConfig } from '../config/env.js';
import { publicPlans } from '../config/plans.js';
import {
  activateDemoCheckout,
  billingSummary,
  createCheckout,
  createPortal,
  demoMode,
  getDemoCheckout,
} from '../services/billingService.js';

/**
 * Company management for the caller's own company only (owner/admin).
 * Billing actions (checkout/portal/plan) are owner-only and go through
 * Stripe when configured, or a clearly-labelled local demo flow when
 * STRIPE_SECRET_KEY is absent. Deactivation (owner-only, name-confirmed) blocks
 * all logins/sessions for the company but keeps data for export/recovery —
 * hard deletion is intentionally not offered here.
 */
export function createCompanyRoutes(db: DB, config: AppConfig): Router {
  const router = Router();

  async function usage(companyId: number) {
    const [employees, documents, payslips, candidates] = await Promise.all([
      countEmployees(db, companyId),
      db.prepare(`SELECT COUNT(*) AS c FROM documents WHERE company_id = ?`).get(companyId) as Promise<{ c: number }>,
      db.prepare(`SELECT COUNT(*) AS c FROM payslips WHERE company_id = ?`).get(companyId) as Promise<{ c: number }>,
      db.prepare(`SELECT COUNT(*) AS c FROM candidates WHERE company_id = ?`).get(companyId) as Promise<{ c: number }>,
    ]);
    return {
      employees,
      documents: Number(documents.c),
      payslips: Number(payslips.c),
      candidates: Number(candidates.c),
    };
  }

  // Current company + plan + usage (any signed-in user may read their own
  // company's summary; it contains no other tenant's data).
  router.get('/', requireAuth, async (req, res) => {
    const company = await getCompanyById(db, req.auth!.companyId);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const counts = await usage(company.id);
    res.json({
      company: companyToApi(company, counts.employees),
      usage: counts,
      limits: { employees: company.employee_limit },
      plans: publicPlans(),
    });
  });

  // Update name / branding basics (owner/admin). Keeps per-company settings
  // in sync so public branding, offer letters and emails use the same values.
  router.patch('/', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(120).optional(),
          brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          companyEmail: z.string().trim().email().max(200).optional().or(z.literal('')),
          companyPhone: z.string().trim().max(40).optional(),
          companyAddress: z.string().trim().max(500).optional(),
          companyWebsite: z.string().trim().max(200).optional(),
        })
        .parse(req.body ?? {});
      const companyId = req.auth!.companyId;
      const settingsUpdate: Record<string, unknown> = {};
      if (data.name !== undefined) settingsUpdate.company_name = data.name;
      if (data.brandColor !== undefined) settingsUpdate.brand_color = data.brandColor;
      if (data.companyEmail !== undefined) settingsUpdate.company_email = data.companyEmail;
      if (data.companyPhone !== undefined) settingsUpdate.company_phone = data.companyPhone;
      if (data.companyAddress !== undefined) settingsUpdate.company_address = data.companyAddress;
      if (data.companyWebsite !== undefined) settingsUpdate.company_website = data.companyWebsite;
      if (Object.keys(settingsUpdate).length > 0) {
        await updateSettings(db, settingsUpdate, req.auth!.userId, companyId);
      }
      await recordAudit(db, {
        companyId,
        actorUserId: req.auth!.userId,
        action: 'COMPANY_UPDATED',
        entityType: 'company',
        entityId: companyId,
        details: `Updated company details: ${Object.keys(data).join(', ') || 'none'}`,
        ipAddress: req.ip || '',
      });
      const company = await getCompanyById(db, companyId);
      const settings = await getAllSettings(db, companyId);
      res.json({
        company: companyToApi(company!, await countEmployees(db, companyId)),
        branding: {
          companyName: settings.company_name,
          brandColor: settings.brand_color,
          companyEmail: settings.company_email || '',
          companyPhone: settings.company_phone || '',
          companyAddress: settings.company_address || '',
          companyWebsite: settings.company_website || '',
          hasLogo: Boolean(settings.company_logo_path),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/billing', requireAuth, requireStrictAdmin, async (req, res) => {
    const company = await getCompanyById(db, req.auth!.companyId);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const summary = await billingSummary(db, config, company);
    res.json({ ...summary, usage: await usage(company.id), limits: { employees: company.employee_limit } });
  });

  // Owner-only: start Stripe Checkout (subscription, quantity = current
  // employee count) or, in demo mode, a local mock checkout.
  router.post('/billing/checkout', requireAuth, requireOwner, async (req, res, next) => {
    try {
      const { plan, interval } = z
        .object({ plan: z.enum(['starter', 'growth', 'business']), interval: z.enum(['monthly', 'annual']) })
        .parse(req.body ?? {});
      const company = await getCompanyById(db, req.auth!.companyId);
      if (!company) {
        res.status(404).json({ error: 'Company not found' });
        return;
      }
      const result = await createCheckout(db, config, company, req.auth!.email, plan, interval);
      await recordAudit(db, {
        companyId: company.id,
        actorUserId: req.auth!.userId,
        action: 'BILLING_CHECKOUT_STARTED',
        entityType: 'company',
        entityId: company.id,
        details: `Checkout started for ${plan}/${interval} (${result.seats} seats${result.demoMode ? ', demo mode' : ''})`,
        ipAddress: req.ip || '',
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Owner-only: Stripe Customer Portal (card, invoices, cancel) or demo portal.
  router.post('/billing/portal', requireAuth, requireOwner, async (req, res, next) => {
    try {
      const company = await getCompanyById(db, req.auth!.companyId);
      if (!company) {
        res.status(404).json({ error: 'Company not found' });
        return;
      }
      res.json(await createPortal(db, config, company));
    } catch (err) {
      next(err);
    }
  });

  // Demo-mode mock checkout (owner-authenticated, own company only).
  router.get('/billing/demo-checkout', requireAuth, requireOwner, async (req, res) => {
    if (!demoMode(config)) {
      res.status(400).json({ error: 'Demo checkout is only available when Stripe is not configured' });
      return;
    }
    const sessionId = String(req.query.session || '');
    const session = await getDemoCheckout(db, req.auth!.companyId, sessionId);
    if (!session) {
      res.status(404).json({ error: 'Demo checkout session not found' });
      return;
    }
    res.json({
      demoMode: true,
      note: 'Demo checkout — Stripe is not configured, so no payment will be taken. Confirm to activate the subscription locally.',
      session: session.sessionId,
      plan: session.plan,
      interval: session.interval,
      seats: session.seats,
      pricePerEmployeePerMonthGbp:
        session.interval === 'annual' ? PLANS[session.plan].annualPriceGbp : PLANS[session.plan].monthlyPriceGbp,
      confirm: { method: 'POST', url: '/api/company/billing/demo-checkout/confirm', body: { session: session.sessionId } },
      cancel: { method: 'POST', url: '/api/company/billing/demo-checkout/cancel', body: { session: session.sessionId } },
    });
  });

  router.post('/billing/demo-checkout/confirm', requireAuth, requireOwner, async (req, res, next) => {
    try {
      if (!demoMode(config)) {
        res.status(400).json({ error: 'Demo checkout is only available when Stripe is not configured' });
        return;
      }
      const { session: sessionId } = z.object({ session: z.string().min(1) }).parse(req.body ?? {});
      const company = await getCompanyById(db, req.auth!.companyId);
      const session = await getDemoCheckout(db, req.auth!.companyId, sessionId);
      if (!company || !session) {
        res.status(404).json({ error: 'Demo checkout session not found' });
        return;
      }
      const updated = await activateDemoCheckout(db, company, session);
      await recordAudit(db, {
        companyId: company.id,
        actorUserId: req.auth!.userId,
        action: 'BILLING_DEMO_CHECKOUT_CONFIRMED',
        entityType: 'company',
        entityId: company.id,
        details: `Demo subscription activated: ${session.plan}/${session.interval}, ${session.seats} seats (no payment taken)`,
        ipAddress: req.ip || '',
      });
      res.json({
        ok: true,
        demoMode: true,
        note: 'Demo subscription activated locally. No payment was taken.',
        billing: await billingSummary(db, config, updated!),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/billing/demo-checkout/cancel', requireAuth, requireOwner, async (req, res) => {
    if (!demoMode(config)) {
      res.status(400).json({ error: 'Demo checkout is only available when Stripe is not configured' });
      return;
    }
    res.json({ ok: true, demoMode: true, note: 'Demo checkout cancelled; nothing changed.' });
  });

  // Demo-mode portal: subscription info + cancel action.
  router.get('/billing/demo-portal', requireAuth, requireOwner, async (req, res) => {
    if (!demoMode(config)) {
      res.status(400).json({ error: 'Demo portal is only available when Stripe is not configured' });
      return;
    }
    const company = await getCompanyById(db, req.auth!.companyId);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    res.json({
      demoMode: true,
      note: 'Demo billing portal — Stripe is not configured; no payment method is stored.',
      billing: await billingSummary(db, config, company),
      actions: {
        cancelSubscription: { method: 'POST', url: '/api/company/billing/demo-portal/cancel' },
        changePlan: { method: 'POST', url: '/api/company/billing/checkout', body: { plan: 'growth', interval: 'annual' } },
      },
    });
  });

  router.post('/billing/demo-portal/cancel', requireAuth, requireOwner, async (req, res) => {
    if (!demoMode(config)) {
      res.status(400).json({ error: 'Demo portal is only available when Stripe is not configured' });
      return;
    }
    const companyId = req.auth!.companyId;
    await db
      .prepare(`UPDATE companies SET subscription_status = 'canceled', updated_at = ? WHERE id = ?`)
      .run(nowIso(), companyId);
    await recordAudit(db, {
      companyId,
      actorUserId: req.auth!.userId,
      action: 'BILLING_DEMO_SUBSCRIPTION_CANCELED',
      entityType: 'company',
      entityId: companyId,
      details: 'Demo subscription canceled via demo portal',
      ipAddress: req.ip || '',
    });
    const company = await getCompanyById(db, companyId);
    res.json({ ok: true, demoMode: true, billing: await billingSummary(db, config, company!) });
  });

  // Soft plan change — DEMO MODE ONLY. In live mode plan changes go through
  // Stripe Checkout / Customer Portal so payment matches the plan.
  router.patch('/plan', requireAuth, requireOwner, async (req, res, next) => {
    try {
      if (!demoMode(config)) {
        res.status(400).json({
          error: 'Plan changes go through Stripe Checkout or the Customer Portal when billing is live.',
          checkoutRequired: true,
          checkout: { method: 'POST', url: '/api/company/billing/checkout' },
          portal: { method: 'POST', url: '/api/company/billing/portal' },
        });
        return;
      }
      const { plan } = z.object({ plan: z.enum(['starter', 'growth', 'business']) }).parse(req.body ?? {});
      const companyId = req.auth!.companyId;
      await db
        .prepare(`UPDATE companies SET plan = ?, employee_limit = ?, updated_at = ? WHERE id = ?`)
        .run(plan, PLANS[plan].employeeLimit, nowIso(), companyId);
      await recordAudit(db, {
        companyId,
        actorUserId: req.auth!.userId,
        action: 'COMPANY_PLAN_CHANGED',
        entityType: 'company',
        entityId: companyId,
        details: `Plan changed to ${plan} in demo mode (employee limit ${PLANS[plan].employeeLimit ?? 'unlimited'}; no payment taken)`,
        ipAddress: req.ip || '',
      });
      const company = await getCompanyById(db, companyId);
      res.json({
        company: companyToApi(company!, await countEmployees(db, companyId)),
        demoMode: true,
        stripeConfigured: false,
        note: 'Demo mode: plan updated locally. No payment was taken.',
      });
    } catch (err) {
      next(err);
    }
  });

  // JSON export of the caller's company data only. Metadata only: no
  // password hashes, tokens, or file contents.
  router.get('/export', requireAuth, requireStrictAdmin, async (req, res) => {
    const companyId = req.auth!.companyId;
    const company = await getCompanyById(db, companyId);
    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }
    const [settings, employees, departments, leaveRequests, documents, payslips, candidates, jobOpenings] =
      await Promise.all([
        getAllSettings(db, companyId),
        db.prepare(
          `SELECT id, employee_code, full_name, email, phone, department_id, job_title, manager_employee_id,
                  employment_type, employment_status, start_date, end_date, onboarding_status, verification_status,
                  created_at, updated_at
           FROM employees WHERE company_id = ? ORDER BY id ASC`
        ).all(companyId),
        db.prepare(`SELECT id, name, code, description, is_active, created_at FROM departments WHERE company_id = ? ORDER BY id ASC`).all(companyId),
        db.prepare(
          `SELECT lr.id, lr.employee_id, lt.name AS leave_type, lr.start_date, lr.end_date, lr.total_days,
                  lr.reason, lr.status, lr.created_at, lr.updated_at
           FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id AND lt.company_id = lr.company_id
           WHERE lr.company_id = ? ORDER BY lr.id ASC`
        ).all(companyId),
        db.prepare(
          `SELECT id, title, category_id, folder_name, owner_employee_id, scope, original_filename, mime_type,
                  file_size, version, expiry_date, document_date, verification_status, created_at, updated_at
           FROM documents WHERE company_id = ? ORDER BY id ASC`
        ).all(companyId),
        db.prepare(
          `SELECT id, employee_id, pay_month, pay_year, title, original_filename, mime_type, file_size,
                  status, is_official, delivery_status, created_at, updated_at
           FROM payslips WHERE company_id = ? ORDER BY id ASC`
        ).all(companyId),
        db.prepare(
          `SELECT id, opening_id, department_id, full_name, email, phone, job_title, source, stage, rating,
                  converted_employee_id, created_at, updated_at
           FROM candidates WHERE company_id = ? ORDER BY id ASC`
        ).all(companyId),
        db.prepare(
          `SELECT id, title, department_id, location, employment_type, status, openings_count, created_at, updated_at
           FROM job_openings WHERE company_id = ? ORDER BY id ASC`
        ).all(companyId),
      ]);
    const { company_logo_path: _logoPath, ...safeSettings } = settings as Record<string, unknown>;
    await recordAudit(db, {
      companyId,
      actorUserId: req.auth!.userId,
      action: 'COMPANY_DATA_EXPORTED',
      entityType: 'company',
      entityId: companyId,
      details: 'Exported company data as JSON (metadata only, no secrets or file contents)',
      ipAddress: req.ip || '',
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${company.slug}-export.json"`);
    res.json({
      exportedAt: nowIso(),
      company: companyToApi(company, (employees as unknown[]).length),
      settings: safeSettings,
      employees,
      departments,
      leaveRequests,
      documents,
      payslips,
      candidates,
      jobOpenings,
    });
  });

  // Owner-only deactivation with typed company-name confirmation. Blocks all
  // logins and terminates every session for the company; data is retained
  // (export before deactivating if needed). Hard delete is not offered.
  router.post('/deactivate', requireAuth, requireOwner, async (req, res, next) => {
    try {
      const { confirmCompanyName } = z
        .object({ confirmCompanyName: z.string().trim().min(1).max(120) })
        .parse(req.body ?? {});
      const companyId = req.auth!.companyId;
      const company = await getCompanyById(db, companyId);
      if (!company) {
        res.status(404).json({ error: 'Company not found' });
        return;
      }
      if (confirmCompanyName !== company.name) {
        res.status(400).json({ error: 'Confirmation does not match your company name' });
        return;
      }
      const now = nowIso();
      await recordAudit(db, {
        companyId,
        actorUserId: req.auth!.userId,
        action: 'COMPANY_DEACTIVATED',
        entityType: 'company',
        entityId: companyId,
        details: `Owner deactivated company "${company.name}". All sessions terminated; data retained.`,
        ipAddress: req.ip || '',
      });
      await db.prepare(`UPDATE companies SET status = 'deactivated', updated_at = ? WHERE id = ?`).run(now, companyId);
      await db
        .prepare(
          `UPDATE sessions SET terminated_at = ?, termination_reason = 'admin_terminated'
           WHERE company_id = ? AND termination_reason = 'active'`
        )
        .run(now, companyId);
      res.clearCookie('skm_session', { path: '/' });
      res.json({
        ok: true,
        status: 'deactivated',
        note: 'Company deactivated. All users are signed out and cannot sign in. Data is retained; contact support to reactivate.',
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

