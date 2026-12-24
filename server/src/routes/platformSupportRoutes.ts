import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';
import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import { isAdminRole, requireAuth } from '../middleware/auth.js';
import { runWithRlsBypass } from '../db/tenantContext.js';
import { recordAudit } from '../services/auditService.js';
import { notifyUser } from '../services/notificationService.js';
import { sendEmail } from '../services/mailService.js';
import { recordError } from '../services/errorLogService.js';
import { createUploadMiddleware, sendPrivateFile } from '../storage/fileStorage.js';
import { PRODUCT_NAME } from '../config/brand.js';

/**
 * Vendor customer-support centre.
 *
 * Two-level routing:
 *  - Company Owner/Admin with an app problem -> platform ticket here
 *    (/api/support/tickets), seen by the product owner in the console.
 *  - Employee/Manager with a problem -> internal company support
 *    (/api/comms/support) for their own owner/admin; never the platform
 *    console, unless the owner/admin escalates it
 *    (POST /api/support/escalate/:internalTicketId).
 *
 * Platform side (/api/platform/*): ONLY users whose email is in the
 * PLATFORM_ADMIN_EMAILS allowlist (env; empty = nobody). This is cross-tenant
 * by design, so handlers run under an explicit RLS bypass AFTER the
 * allowlist check, and every view/reply/status change is audit-logged.
 */

export function isPlatformAdmin(req: Request, config: AppConfig): boolean {
  const email = (req.auth?.email || '').trim().toLowerCase();
  return Boolean(email) && (config.platformAdminEmails || []).includes(email);
}

const CATEGORIES = ['general', 'billing', 'bug', 'how_to', 'account', 'feature_request', 'other'] as const;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
const STATUSES = ['open', 'in_progress', 'waiting_on_customer', 'resolved', 'closed'] as const;
const ALLOWED_ATTACHMENT_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.txt', '.log']);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

function attachmentError(file: Express.Multer.File | undefined): string | null {
  if (!file) return null;
  const ext = (file.originalname.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
  if (!ALLOWED_ATTACHMENT_EXT.has(ext)) {
    return 'Attachment must be an image (PNG/JPG/GIF/WebP), PDF, or text/log file.';
  }
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Attachment must be 5 MB or smaller.';
  return null;
}

function discardUpload(file: Express.Multer.File | undefined): void {
  if (file && !file.path.startsWith('supabase://')) {
    try { fs.rmSync(file.path, { force: true }); } catch { /* ignore */ }
  }
}

type Row = Record<string, unknown>;

function ticketView(t: Row) {
  return {
    id: Number(t.id),
    ticketNumber: String(t.ticket_number),
    companyId: Number(t.company_id),
    companyName: t.company_name ? String(t.company_name) : undefined,
    createdByUserId: Number(t.created_by_user_id),
    createdByName: t.created_by_name ? String(t.created_by_name) : undefined,
    createdByEmail: t.created_by_email ? String(t.created_by_email) : undefined,
    category: String(t.category),
    subject: String(t.subject),
    priority: String(t.priority),
    status: String(t.status),
    pageUrl: String(t.page_url || ''),
    browser: String(t.browser || ''),
    appVersion: String(t.app_version || ''),
    firstResponseAt: (t.first_response_at as string) || null,
    resolvedAt: (t.resolved_at as string) || null,
    messageCount: t.message_count != null ? Number(t.message_count) : undefined,
    escalatedFromTicketId: t.escalated_from_ticket_id != null ? Number(t.escalated_from_ticket_id) : null,
    createdAt: String(t.created_at),
    updatedAt: String(t.updated_at),
  };
}

function messageView(m: Row) {
  return {
    id: Number(m.id),
    ticketId: Number(m.ticket_id),
    senderUserId: Number(m.sender_user_id),
    senderName: m.sender_name ? String(m.sender_name) : undefined,
    senderKind: String(m.sender_kind),
    message: String(m.message),
    isInternalNote: Boolean(m.is_internal_note),
    attachmentName: (m.attachment_name as string) || null,
    hasAttachment: Boolean(m.attachment_path),
    createdAt: String(m.created_at),
  };
}

export function createPlatformSupportRoutes(db: DB, config: AppConfig) {
  const router = Router();
  const upload = createUploadMiddleware(config.storageDir, 'support-attachments', MAX_ATTACHMENT_BYTES);

  const requirePlatformAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) { res.status(401).json({ error: 'Authentication required' }); return; }
    if (!isPlatformAdmin(req, config)) {
      res.status(403).json({ error: 'Platform support console access required' });
      return;
    }
    // Cross-tenant by design, only after the allowlist check above.
    runWithRlsBypass('platform support console (allowlisted platform admin)', () => next());
  };

  async function auditPlatform(req: Request, action: string, ticketId: number, companyId: number, details: string) {
    await recordAudit(db, {
      companyId,
      actorUserId: req.auth!.userId,
      actorName: `${req.auth!.fullName} (platform support)`,
      action,
      entityType: 'platform_support_ticket',
      entityId: ticketId,
      details,
      ipAddress: req.ip || '',
    });
  }

  // Platform tickets are Owner/Admin only: employees/managers use internal
  // company support for their own owner/admin instead.
  const requireOwnerOrAdmin = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) { res.status(401).json({ error: 'Authentication required' }); return; }
    if (!isAdminRole(req.auth.roleName)) {
      res.status(403).json({
        error: 'Teamware support is for company owners/admins. Please message your company admin instead.',
        code: 'USE_COMPANY_ADMIN_SUPPORT',
      });
      return;
    }
    next();
  };

  // ---------------------------------------------------------- customer side
  router.get('/support/tickets', requireOwnerOrAdmin, async (req, res, next) => {
    try {
      const rows = (await db.prepare(
        `SELECT t.*, (SELECT COUNT(*) FROM platform_support_messages m WHERE m.ticket_id = t.id AND m.is_internal_note = FALSE) AS message_count
         FROM platform_support_tickets t
         WHERE t.company_id = ?
         ORDER BY t.updated_at DESC LIMIT 200`
      ).all(req.auth!.companyId)) as Row[];
      res.json({ tickets: rows.map(ticketView) });
    } catch (err) { next(err); }
  });

  router.post('/support/tickets', requireOwnerOrAdmin, upload.single('attachment'), async (req, res, next) => {
    try {
      const data = z.object({
        subject: z.string().trim().min(3).max(200),
        category: z.enum(CATEGORIES).default('general'),
        priority: z.enum(PRIORITIES).default('normal'),
        description: z.string().trim().min(5).max(10000),
        pageUrl: z.string().max(500).optional().default(''),
        browser: z.string().max(300).optional().default(''),
        appVersion: z.string().max(50).optional().default(''),
      }).parse(req.body);
      const fileErr = attachmentError(req.file);
      if (fileErr) { discardUpload(req.file); res.status(400).json({ error: fileErr }); return; }
      const ts = nowIso();
      const ticketNumber = `TW-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const created = await db.prepare(
        `INSERT INTO platform_support_tickets
           (ticket_number, company_id, created_by_user_id, category, subject, priority, status, page_url, browser, app_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`
      ).run(
        ticketNumber, req.auth!.companyId, req.auth!.userId, data.category, data.subject,
        data.priority, data.pageUrl, data.browser || String(req.headers['user-agent'] || '').slice(0, 300),
        data.appVersion, ts, ts
      );
      const ticketId = Number(created.lastInsertRowid);
      await db.prepare(
        `INSERT INTO platform_support_messages
           (ticket_id, company_id, sender_user_id, sender_kind, message, is_internal_note, attachment_path, attachment_name, attachment_mime, created_at)
         VALUES (?, ?, ?, 'customer', ?, FALSE, ?, ?, ?, ?)`
      ).run(
        ticketId, req.auth!.companyId, req.auth!.userId, data.description,
        req.file ? req.file.path : null, req.file ? req.file.originalname : null,
        req.file ? req.file.mimetype : null, ts
      );
      // Tell the product owner(s) a customer needs help.
      for (const email of config.platformAdminEmails || []) {
        await sendEmail(config, {
          to: email,
          subject: `[${PRODUCT_NAME} support ${ticketNumber}] ${data.subject}`,
          text: [
            `New support ticket from ${req.auth!.companyName} (${req.auth!.fullName}, ${req.auth!.roleDisplayName}).`,
            `Priority: ${data.priority} · Category: ${data.category}`,
            '',
            data.description,
            '',
            'Open the platform support console in Teamware to reply.',
          ].join('\n'),
        });
      }
      res.status(201).json({ ticket: { id: ticketId, ticketNumber, status: 'open' } });
    } catch (err) { discardUpload(req.file); next(err); }
  });

  async function loadCustomerTicket(req: Request, res: Response): Promise<Row | null> {
    const id = Number(req.params.id);
    const ticket = (await db.prepare(
      `SELECT * FROM platform_support_tickets WHERE id = ? AND company_id = ?`
    ).get(id, req.auth!.companyId)) as Row | undefined;
    if (!ticket) { res.status(404).json({ error: 'Support ticket not found' }); return null; }
    return ticket;
  }

  router.get('/support/tickets/:id', requireOwnerOrAdmin, async (req, res, next) => {
    try {
      const ticket = await loadCustomerTicket(req, res);
      if (!ticket) return;
      const messages = (await db.prepare(
        `SELECT m.*, u.username AS sender_name FROM platform_support_messages m
         LEFT JOIN users u ON u.id = m.sender_user_id
         WHERE m.ticket_id = ? AND m.company_id = ? AND m.is_internal_note = FALSE
         ORDER BY m.created_at ASC, m.id ASC`
      ).all(ticket.id, req.auth!.companyId)) as Row[];
      res.json({ ticket: ticketView(ticket), messages: messages.map(messageView) });
    } catch (err) { next(err); }
  });

  router.post('/support/tickets/:id/messages', requireOwnerOrAdmin, upload.single('attachment'), async (req, res, next) => {
    try {
      const ticket = await loadCustomerTicket(req, res);
      if (!ticket) { discardUpload(req.file); return; }
      const data = z.object({ message: z.string().trim().min(1).max(10000) }).parse(req.body);
      const fileErr = attachmentError(req.file);
      if (fileErr) { discardUpload(req.file); res.status(400).json({ error: fileErr }); return; }
      const ts = nowIso();
      await db.prepare(
        `INSERT INTO platform_support_messages
           (ticket_id, company_id, sender_user_id, sender_kind, message, is_internal_note, attachment_path, attachment_name, attachment_mime, created_at)
         VALUES (?, ?, ?, 'customer', ?, FALSE, ?, ?, ?, ?)`
      ).run(
        ticket.id, req.auth!.companyId, req.auth!.userId, data.message,
        req.file ? req.file.path : null, req.file ? req.file.originalname : null,
        req.file ? req.file.mimetype : null, ts
      );
      // A customer reply reopens resolved/closed/waiting tickets.
      await db.prepare(
        `UPDATE platform_support_tickets
         SET updated_at = ?,
             status = CASE WHEN status IN ('resolved','closed','waiting_on_customer') THEN 'open' ELSE status END,
             resolved_at = CASE WHEN status IN ('resolved','closed') THEN NULL ELSE resolved_at END
         WHERE id = ? AND company_id = ?`
      ).run(ts, ticket.id, req.auth!.companyId);
      res.status(201).json({ ok: true });
    } catch (err) { discardUpload(req.file); next(err); }
  });

  router.get('/support/tickets/:id/messages/:messageId/attachment', requireOwnerOrAdmin, async (req, res, next) => {
    try {
      const ticket = await loadCustomerTicket(req, res);
      if (!ticket) return;
      const msg = (await db.prepare(
        `SELECT * FROM platform_support_messages
         WHERE id = ? AND ticket_id = ? AND company_id = ? AND is_internal_note = FALSE`
      ).get(Number(req.params.messageId), ticket.id, req.auth!.companyId)) as Row | undefined;
      if (!msg || !msg.attachment_path) { res.status(404).json({ error: 'Attachment not found' }); return; }
      sendPrivateFile(req, res, config.storageDir, String(msg.attachment_path),
        String(msg.attachment_name || 'attachment'), String(msg.attachment_mime || 'application/octet-stream'), true);
    } catch (err) { next(err); }
  });


  // Owner/Admin escalates an internal employee ticket to Teamware support
  // when it turns out to be an app issue. Copies the visible thread (never
  // internal notes) into a new platform ticket, linked both ways.
  router.post('/support/escalate/:internalTicketId', requireOwnerOrAdmin, async (req, res, next) => {
    try {
      const data = z.object({
        note: z.string().trim().max(4000).optional().default(''),
        category: z.enum(CATEGORIES).optional().default('bug'),
      }).parse(req.body ?? {});
      const internal = (await db.prepare(
        `SELECT st.*, e.full_name AS employee_name FROM support_tickets st
         JOIN employees e ON e.id = st.employee_id AND e.company_id = st.company_id
         WHERE st.id = ? AND st.company_id = ?`
      ).get(Number(req.params.internalTicketId), req.auth!.companyId)) as Row | undefined;
      if (!internal) { res.status(404).json({ error: 'Internal support ticket not found' }); return; }
      if (internal.escalated_platform_ticket_id) {
        res.status(409).json({
          error: 'This ticket has already been escalated to Teamware support.',
          platformTicketId: Number(internal.escalated_platform_ticket_id),
        });
        return;
      }
      const messages = (await db.prepare(
        `SELECT sm.message, sm.created_at, COALESCE(e.full_name, u.username) AS sender_name
         FROM support_messages sm
         JOIN users u ON u.id = sm.sender_user_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = sm.company_id
         WHERE sm.ticket_id = ? AND sm.company_id = ? AND sm.is_internal_note = FALSE
         ORDER BY sm.created_at ASC, sm.id ASC`
      ).all(internal.id, req.auth!.companyId)) as Row[];
      const priorityMap: Record<string, string> = { low: 'low', medium: 'normal', high: 'high', urgent: 'urgent' };
      const priority = priorityMap[String(internal.priority)] || 'normal';
      const description = [
        `Escalated by ${req.auth!.fullName} (${req.auth!.roleDisplayName}) from internal ticket ${internal.ticket_number}, raised by ${internal.employee_name}.`,
        data.note ? `\nEscalation note: ${data.note}` : '',
        '\n--- Internal conversation ---',
        ...messages.map((m) => `${m.sender_name}: ${m.message}`),
      ].filter(Boolean).join('\n');
      const ts = nowIso();
      const ticketNumber = `TW-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const created = await db.prepare(
        `INSERT INTO platform_support_tickets
           (ticket_number, company_id, created_by_user_id, category, subject, priority, status, page_url, browser, app_version, escalated_from_ticket_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', '', '', '', ?, ?, ?)`
      ).run(
        ticketNumber, req.auth!.companyId, req.auth!.userId, data.category,
        String(internal.subject).slice(0, 200), priority, internal.id, ts, ts
      );
      const platformTicketId = Number(created.lastInsertRowid);
      await db.prepare(
        `INSERT INTO platform_support_messages
           (ticket_id, company_id, sender_user_id, sender_kind, message, is_internal_note, created_at)
         VALUES (?, ?, ?, 'customer', ?, FALSE, ?)`
      ).run(platformTicketId, req.auth!.companyId, req.auth!.userId, description.slice(0, 10000), ts);
      await db.prepare(
        `UPDATE support_tickets SET escalated_platform_ticket_id = ?, updated_at = ? WHERE id = ? AND company_id = ?`
      ).run(platformTicketId, ts, internal.id, req.auth!.companyId);
      await db.prepare(
        `INSERT INTO support_messages (company_id, ticket_id, sender_user_id, message, is_internal_note, created_at)
         VALUES (?, ?, ?, ?, TRUE, ?)`
      ).run(req.auth!.companyId, internal.id, req.auth!.userId,
        `Escalated to ${PRODUCT_NAME} support as ticket ${ticketNumber}.`, ts);
      await recordAudit(db, {
        companyId: req.auth!.companyId,
        actorUserId: req.auth!.userId,
        action: 'SUPPORT_TICKET_ESCALATED',
        entityType: 'support_ticket',
        entityId: Number(internal.id),
        details: `Escalated internal ticket ${internal.ticket_number} to ${PRODUCT_NAME} support (${ticketNumber})`,
        ipAddress: req.ip || '',
      });
      for (const email of config.platformAdminEmails || []) {
        await sendEmail(config, {
          to: email,
          subject: `[${PRODUCT_NAME} support ${ticketNumber}] Escalated: ${internal.subject}`,
          text: [
            `${req.auth!.companyName} escalated an employee ticket to ${PRODUCT_NAME} support.`,
            `Priority: ${priority}`,
            '',
            description,
            '',
            'Open the platform support console in Teamware to reply.',
          ].join('\n'),
        });
      }
      res.status(201).json({ ticket: { id: platformTicketId, ticketNumber, status: 'open' } });
    } catch (err) { next(err); }
  });

  // ---------------------------------------------------------- error reports
  router.post('/errors/report', requireAuth, async (req, res, next) => {
    try {
      const data = z.object({
        message: z.string().trim().min(1).max(1000),
        stack: z.string().max(8000).optional().default(''),
        pageUrl: z.string().max(500).optional().default(''),
      }).parse(req.body);
      await recordError(db, {
        source: 'client',
        message: data.message,
        stack: data.stack,
        companyId: req.auth!.companyId,
        userId: req.auth!.userId,
        pageUrl: data.pageUrl,
      });
      res.json({ ok: true });
    } catch (err) { next(err); }
  });

  // ---------------------------------------------------------- platform side
  router.get('/platform/me', requireAuth, (req, res) => {
    res.json({ isPlatformAdmin: isPlatformAdmin(req, config) });
  });

  router.get('/platform/tickets', requirePlatformAdmin, async (req, res, next) => {
    try {
      const q = z.object({
        status: z.enum([...STATUSES, 'all']).optional().default('all'),
        priority: z.enum([...PRIORITIES, 'all']).optional().default('all'),
        companyId: z.coerce.number().int().positive().optional(),
        search: z.string().max(200).optional().default(''),
      }).parse(req.query);
      const where: string[] = [];
      const params: unknown[] = [];
      if (q.status !== 'all') { where.push('t.status = ?'); params.push(q.status); }
      if (q.priority !== 'all') { where.push('t.priority = ?'); params.push(q.priority); }
      if (q.companyId) { where.push('t.company_id = ?'); params.push(q.companyId); }
      if (q.search.trim()) {
        where.push('(LOWER(t.subject) LIKE ? OR LOWER(t.ticket_number) LIKE ? OR LOWER(c.name) LIKE ?)');
        const like = `%${q.search.trim().toLowerCase()}%`;
        params.push(like, like, like);
      }
      const rows = (await db.prepare(
        `SELECT t.*, c.name AS company_name, u.username AS created_by_name, u.email AS created_by_email,
                (SELECT COUNT(*) FROM platform_support_messages m WHERE m.ticket_id = t.id) AS message_count
         FROM platform_support_tickets t
         JOIN companies c ON c.id = t.company_id
         LEFT JOIN users u ON u.id = t.created_by_user_id
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                  t.updated_at DESC
         LIMIT 300`
      ).all(...params)) as Row[];
      const companies = (await db.prepare(
        `SELECT DISTINCT c.id, c.name FROM companies c
         JOIN platform_support_tickets t ON t.company_id = c.id ORDER BY c.name`
      ).all()) as Row[];
      res.json({
        tickets: rows.map(ticketView),
        companies: companies.map((c) => ({ id: Number(c.id), name: String(c.name) })),
      });
    } catch (err) { next(err); }
  });

  async function loadPlatformTicket(req: Request, res: Response): Promise<Row | null> {
    const ticket = (await db.prepare(
      `SELECT t.*, c.name AS company_name, c.plan, c.seats, c.employee_limit, c.subscription_status,
              c.trial_ends_at, c.current_period_end, c.created_at AS company_created_at, c.status AS company_status,
              u.username AS created_by_name, u.email AS created_by_email
       FROM platform_support_tickets t
       JOIN companies c ON c.id = t.company_id
       LEFT JOIN users u ON u.id = t.created_by_user_id
       WHERE t.id = ?`
    ).get(Number(req.params.id))) as Row | undefined;
    if (!ticket) { res.status(404).json({ error: 'Support ticket not found' }); return null; }
    return ticket;
  }

  router.get('/platform/tickets/:id', requirePlatformAdmin, async (req, res, next) => {
    try {
      const ticket = await loadPlatformTicket(req, res);
      if (!ticket) return;
      const messages = (await db.prepare(
        `SELECT m.*, u.username AS sender_name FROM platform_support_messages m
         LEFT JOIN users u ON u.id = m.sender_user_id
         WHERE m.ticket_id = ? ORDER BY m.created_at ASC, m.id ASC`
      ).all(ticket.id)) as Row[];
      const seatsUsed = (await db.prepare(
        `SELECT COUNT(*) AS n FROM employees WHERE company_id = ? AND employment_status = 'active'`
      ).get(ticket.company_id)) as { n: number };
      await auditPlatform(req, 'PLATFORM_SUPPORT_TICKET_VIEWED', Number(ticket.id), Number(ticket.company_id),
        `Viewed support ticket ${ticket.ticket_number} (${ticket.company_name})`);
      res.json({
        ticket: ticketView(ticket),
        messages: messages.map(messageView),
        company: {
          id: Number(ticket.company_id),
          name: String(ticket.company_name),
          plan: String(ticket.plan),
          seats: Number(ticket.seats),
          seatsUsed: Number(seatsUsed.n),
          employeeLimit: ticket.employee_limit != null ? Number(ticket.employee_limit) : null,
          subscriptionStatus: String(ticket.subscription_status),
          trialEndsAt: (ticket.trial_ends_at as string) || null,
          currentPeriodEnd: (ticket.current_period_end as string) || null,
          status: String(ticket.company_status),
          createdAt: String(ticket.company_created_at),
        },
      });
    } catch (err) { next(err); }
  });

  router.post('/platform/tickets/:id/messages', requirePlatformAdmin, upload.single('attachment'), async (req, res, next) => {
    try {
      const ticket = await loadPlatformTicket(req, res);
      if (!ticket) { discardUpload(req.file); return; }
      const data = z.object({
        message: z.string().trim().min(1).max(10000),
        internalNote: z.union([z.boolean(), z.enum(['true', 'false'])]).optional().default(false),
      }).parse(req.body);
      const internal = data.internalNote === true || data.internalNote === 'true';
      const fileErr = attachmentError(req.file);
      if (fileErr) { discardUpload(req.file); res.status(400).json({ error: fileErr }); return; }
      const ts = nowIso();
      await db.prepare(
        `INSERT INTO platform_support_messages
           (ticket_id, company_id, sender_user_id, sender_kind, message, is_internal_note, attachment_path, attachment_name, attachment_mime, created_at)
         VALUES (?, ?, ?, 'platform', ?, ?, ?, ?, ?, ?)`
      ).run(
        ticket.id, ticket.company_id, req.auth!.userId, data.message, internal,
        req.file ? req.file.path : null, req.file ? req.file.originalname : null,
        req.file ? req.file.mimetype : null, ts
      );
      if (!internal) {
        await db.prepare(
          `UPDATE platform_support_tickets
           SET updated_at = ?,
               first_response_at = COALESCE(first_response_at, ?),
               status = CASE WHEN status IN ('open','resolved','closed') THEN 'waiting_on_customer' ELSE status END
           WHERE id = ?`
        ).run(ts, ts, ticket.id);
        // Notify + email the customer who raised it.
        await notifyUser(db, {
          companyId: Number(ticket.company_id),
          userId: Number(ticket.created_by_user_id),
          category: 'support',
          title: `Support reply on ${ticket.ticket_number}`,
          message: `${PRODUCT_NAME} support replied to “${ticket.subject}”.`,
          linkUrl: '/contact-support',
        });
        if (ticket.created_by_email) {
          await sendEmail(config, {
            to: String(ticket.created_by_email),
            subject: `Re: [${PRODUCT_NAME} support ${ticket.ticket_number}] ${ticket.subject}`,
            text: [
              `Hello ${ticket.created_by_name || 'there'},`,
              '',
              data.message,
              '',
              `You can reply in ${PRODUCT_NAME} under Contact support (ticket ${ticket.ticket_number}).`,
            ].join('\n'),
          });
        }
      } else {
        await db.prepare(`UPDATE platform_support_tickets SET updated_at = ? WHERE id = ?`).run(ts, ticket.id);
      }
      await auditPlatform(req, internal ? 'PLATFORM_SUPPORT_INTERNAL_NOTE' : 'PLATFORM_SUPPORT_REPLIED',
        Number(ticket.id), Number(ticket.company_id),
        `${internal ? 'Internal note' : 'Reply'} on support ticket ${ticket.ticket_number} (${ticket.company_name})`);
      res.status(201).json({ ok: true });
    } catch (err) { discardUpload(req.file); next(err); }
  });

  router.patch('/platform/tickets/:id', requirePlatformAdmin, async (req, res, next) => {
    try {
      const ticket = await loadPlatformTicket(req, res);
      if (!ticket) return;
      const data = z.object({
        status: z.enum(STATUSES).optional(),
        priority: z.enum(PRIORITIES).optional(),
      }).parse(req.body);
      const ts = nowIso();
      const status = data.status ?? String(ticket.status);
      const priority = data.priority ?? String(ticket.priority);
      await db.prepare(
        `UPDATE platform_support_tickets
         SET status = ?, priority = ?, updated_at = ?,
             resolved_at = CASE WHEN ? IN ('resolved','closed') THEN COALESCE(resolved_at, ?) ELSE NULL END
         WHERE id = ?`
      ).run(status, priority, ts, status, ts, ticket.id);
      await auditPlatform(req, 'PLATFORM_SUPPORT_TICKET_UPDATED', Number(ticket.id), Number(ticket.company_id),
        `Support ticket ${ticket.ticket_number}: status ${ticket.status} -> ${status}, priority ${ticket.priority} -> ${priority}`);
      res.json({ ok: true, status, priority });
    } catch (err) { next(err); }
  });

  router.get('/platform/tickets/:id/messages/:messageId/attachment', requirePlatformAdmin, async (req, res, next) => {
    try {
      const msg = (await db.prepare(
        `SELECT * FROM platform_support_messages WHERE id = ? AND ticket_id = ?`
      ).get(Number(req.params.messageId), Number(req.params.id))) as Row | undefined;
      if (!msg || !msg.attachment_path) { res.status(404).json({ error: 'Attachment not found' }); return; }
      sendPrivateFile(req, res, config.storageDir, String(msg.attachment_path),
        String(msg.attachment_name || 'attachment'), String(msg.attachment_mime || 'application/octet-stream'), true);
    } catch (err) { next(err); }
  });

  router.get('/platform/errors', requirePlatformAdmin, async (req, res, next) => {
    try {
      const rows = (await db.prepare(
        `SELECT e.*, c.name AS company_name FROM error_logs e
         LEFT JOIN companies c ON c.id = e.company_id
         ORDER BY e.last_seen_at DESC LIMIT 200`
      ).all()) as Row[];
      await auditPlatform(req, 'PLATFORM_ERRORS_VIEWED', 0, req.auth!.companyId, 'Viewed platform error log');
      res.json({
        errors: rows.map((e) => ({
          id: Number(e.id),
          source: String(e.source),
          message: String(e.message),
          stackHash: String(e.stack_hash),
          stackSample: String(e.stack_sample || ''),
          companyName: e.company_name ? String(e.company_name) : null,
          pageUrl: String(e.page_url || ''),
          occurrenceCount: Number(e.occurrence_count),
          firstSeenAt: String(e.first_seen_at),
          lastSeenAt: String(e.last_seen_at),
        })),
      });
    } catch (err) { next(err); }
  });

  return router;
}
