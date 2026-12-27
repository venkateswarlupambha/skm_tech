import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import {
  isAdminRole,
  requireAdmin,
  requireAuth,
  requireStrictAdmin,
} from '../middleware/auth.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  sendPrivateFile,
} from '../storage/fileStorage.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser, notifyUsers } from '../services/notificationService.js';

export function createCommunicationRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadAttachment = createUploadMiddleware(config.storageDir, 'attachments', 15 * 1024 * 1024);

  // ================= NOTIFICATIONS =================
  router.get('/notifications', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const { category, unreadOnly } = req.query;
    const conditions = ['company_id = ?', 'user_id = ?'];
    const params: (string | number)[] = [auth.companyId, auth.userId];
    if (category && typeof category === 'string' && category !== 'all') {
      conditions.push('category = ?');
      params.push(category);
    }
    if (unreadOnly === 'true') {
      conditions.push('is_read = FALSE');
    }
    const notifications = await db
        .prepare(`SELECT * FROM notifications WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT 150`)
      .all(...params);
    const unreadCount = (
      await db.prepare(`SELECT COUNT(*) AS c FROM notifications WHERE company_id = ? AND user_id = ? AND is_read = FALSE`).get(auth.companyId, auth.userId) as {
        c: number;
      }
    ).c;
    res.json({ notifications, unreadCount });
  });

  router.post('/notifications/:id/read', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    await db.prepare(`UPDATE notifications SET is_read = TRUE, read_at = ? WHERE id = ? AND user_id = ? AND company_id = ?`).run(
      nowIso(),
      id,
      req.auth!.userId,
      req.auth!.companyId
    );
    res.json({ ok: true });
  });

  router.post('/notifications/read-all', requireAuth, async (req, res) => {
    await db.prepare(`UPDATE notifications SET is_read = TRUE, read_at = ? WHERE user_id = ? AND company_id = ? AND is_read = FALSE`).run(
      nowIso(),
      req.auth!.userId,
      req.auth!.companyId
    );
    res.json({ ok: true });
  });

  // ================= SUPPORT TICKETS =================
  router.get('/support', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';
    const { status, category, search } = req.query;

    const conditions = ['st.company_id = ?'];
    const params: (string | number)[] = [auth.companyId];

    if (!isAdmin) {
      conditions.push('st.employee_id = ?');
      params.push(auth.employeeId ?? -1);
    }
    if (status && typeof status === 'string' && status !== 'all') {
      conditions.push('st.status = ?');
      params.push(status);
    }
    if (category && typeof category === 'string' && category !== 'all') {
      conditions.push('st.category = ?');
      params.push(category);
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(st.ticket_number LIKE ? OR st.subject LIKE ? OR e.full_name LIKE ?)`);
      params.push(q, q, q);
    }

    const tickets = await db
        .prepare(
        `SELECT st.*, e.full_name AS employee_name, e.employee_code, d.name AS department_name
         FROM support_tickets st
         JOIN employees e ON e.id = st.employee_id AND e.company_id = st.company_id
         LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = st.company_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY st.updated_at DESC`
      )
      .all(...params);

    res.json({ tickets });
  });

  router.get('/support/:id', requireAuth, async (req, res) => {
    const ticketId = Number(req.params.id);
    const auth = req.auth!;
    const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';

    const ticket = await db
        .prepare(
        `SELECT st.*, e.full_name AS employee_name, e.employee_code, e.user_id AS employee_user_id
         FROM support_tickets st
         JOIN employees e ON e.id = st.employee_id AND e.company_id = st.company_id
         WHERE st.id = ? AND st.company_id = ?`
      )
      .get(ticketId, auth.companyId) as (Record<string, unknown> & { employee_id: number }) | undefined;

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found' });
      return;
    }
    if (!isAdmin && ticket.employee_id !== auth.employeeId) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    // Hide internal admin notes from employees
    const messages = await db
        .prepare(
        `SELECT sm.*, COALESCE(e.full_name, u.username) AS sender_name, r.name AS sender_role
         FROM support_messages sm
         JOIN users u ON u.id = sm.sender_user_id
         JOIN roles r ON r.id = u.role_id
         LEFT JOIN employees e ON e.user_id = u.id
         WHERE sm.ticket_id = ? AND sm.company_id = ? ${isAdmin ? '' : 'AND sm.is_internal_note = FALSE'}
         ORDER BY sm.created_at ASC`
      )
      .all(ticketId, auth.companyId);

    res.json({ ticket, messages });
  });

  router.post('/support', requireAuth, uploadAttachment.single('attachment'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required to create a ticket' });
        return;
      }
      const data = z
        .object({
          category: z.string().trim().min(1).max(80).default('General'),
          subject: z.string().trim().min(3).max(200),
          priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
          message: z.string().trim().min(2).max(4000),
        })
        .parse(req.body);

      const now = nowIso();
      const ticketNumber = `TKT-${Date.now().toString().slice(-6)}`;
      const attPath = req.file ? getRelativeStoragePath(config.storageDir, req.file.path) : null;
      const attName = req.file ? req.file.originalname : null;

      const ticketId = await withTransaction(db, async (db) => {
        const r = await db
        .prepare(
            `INSERT INTO support_tickets (company_id, ticket_number, employee_id, category, subject, priority, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`
          )
          .run(auth.companyId, ticketNumber, auth.employeeId, data.category, data.subject, data.priority, now, now);
        const tid = Number(r.lastInsertRowid);

        await db.prepare(
          `INSERT INTO support_messages (company_id, ticket_id, sender_user_id, message, is_internal_note, attachment_path, attachment_name, created_at)
           VALUES (?, ?, ?, ?, FALSE, ?, ?, ?)`
        ).run(auth.companyId, tid, auth.userId, data.message, attPath, attName, now);

        await notifyAdmins(db, {
          category: 'support',
          title: `New Support Ticket ${ticketNumber}`,
          message: `${auth.fullName}: ${data.subject}`,
          linkUrl: '/admin/support',
        }, auth.companyId);

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'SUPPORT_TICKET_CREATED',
          entityType: 'support_ticket',
          entityId: tid,
          details: `Created support ticket ${ticketNumber}: ${data.subject}`,
          ipAddress: req.ip || '',
        });
        return tid;
      });

      res.status(201).json({ id: ticketId, ticketNumber });
    } catch (err) {
      next(err);
    }
  });

  router.post('/support/:id/reply', requireAuth, uploadAttachment.single('attachment'), async (req, res, next) => {
    try {
      const ticketId = Number(req.params.id);
      const auth = req.auth!;
      const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';

      const ticket = await db
        .prepare(
          `SELECT st.*, e.user_id AS employee_user_id
           FROM support_tickets st
           JOIN employees e ON e.id = st.employee_id AND e.company_id = st.company_id
           WHERE st.id = ? AND st.company_id = ?`
        )
        .get(ticketId, auth.companyId) as
        | { id: number; ticket_number: string; employee_id: number; employee_user_id: number | null; status: string }
        | undefined;

      if (!ticket) {
        res.status(404).json({ error: 'Support ticket not found' });
        return;
      }
      if (!isAdmin && ticket.employee_id !== auth.employeeId) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }

      const data = z
        .object({
          message: z.string().trim().min(1).max(4000),
          isInternalNote: z.union([z.boolean(), z.string()]).optional().default(false),
        })
        .parse(req.body);

      const isInternal = isAdmin && (data.isInternalNote === true || data.isInternalNote === 'true');
      const now = nowIso();
      const attPath = req.file ? getRelativeStoragePath(config.storageDir, req.file.path) : null;
      const attName = req.file ? req.file.originalname : null;

      await withTransaction(db, async (db) => {
        await db.prepare(
          `INSERT INTO support_messages (company_id, ticket_id, sender_user_id, message, is_internal_note, attachment_path, attachment_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(auth.companyId, ticketId, auth.userId, data.message, isInternal ? 1 : 0, attPath, attName, now);

        const nextStatus = isInternal
          ? ticket.status
          : isAdmin
            ? 'waiting_for_employee'
            : 'waiting_for_admin';
        await db.prepare(`UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
          nextStatus,
          now,
          ticketId,
          auth.companyId
        );

        if (!isInternal) {
          if (isAdmin && ticket.employee_user_id) {
            await notifyUser(db, {
              userId: ticket.employee_user_id,
              category: 'support',
              title: `Support Reply (${ticket.ticket_number})`,
              message: `An administrator replied to your support ticket.`,
              linkUrl: '/employee/support',
            });
          } else if (!isAdmin) {
            await notifyAdmins(db, {
              category: 'support',
              title: `Employee Reply (${ticket.ticket_number})`,
              message: `${auth.fullName} replied to ticket ${ticket.ticket_number}.`,
              linkUrl: '/admin/support',
            }, auth.companyId);
          }
        }
      });

      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/support/:id/status', requireAuth, requireAdmin, async (req, res, next) => {
    try {
      const ticketId = Number(req.params.id);
      const { status } = z
        .object({
          status: z.enum(['open', 'in_progress', 'waiting_for_employee', 'waiting_for_admin', 'resolved', 'closed']),
        })
        .parse(req.body);
      const ticket = await db
        .prepare(
          `SELECT st.ticket_number, e.user_id AS employee_user_id
           FROM support_tickets st JOIN employees e ON e.id = st.employee_id AND e.company_id = st.company_id WHERE st.id = ? AND st.company_id = ?`
        )
        .get(ticketId, req.auth!.companyId) as { ticket_number: string; employee_user_id: number | null } | undefined;
      if (!ticket) {
        res.status(404).json({ error: 'Ticket not found' });
        return;
      }

      const now = nowIso();
      await db.prepare(
        `UPDATE support_tickets SET status = ?, updated_at = ?, resolved_at = ? WHERE id = ? AND company_id = ?`
      ).run(status, now, status === 'resolved' || status === 'closed' ? now : null, ticketId, req.auth!.companyId);

      if (ticket.employee_user_id) {
        await notifyUser(db, {
          userId: ticket.employee_user_id,
          category: 'support',
          title: `Ticket ${ticket.ticket_number} Status Updated`,
          message: `Status changed to ${status.replace(/_/g, ' ')}.`,
          linkUrl: '/employee/support',
        });
      }

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'SUPPORT_STATUS_UPDATED',
        entityType: 'support_ticket',
        entityId: ticketId,
        details: `Ticket ${ticket.ticket_number} status -> ${status}`,
        ipAddress: req.ip || '',
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/support/message/:msgId/attachment', requireAuth, async (req, res) => {
    const msgId = Number(req.params.msgId);
    const auth = req.auth!;
    const msg = await db
        .prepare(
        `SELECT sm.attachment_path, sm.attachment_name, sm.is_internal_note, st.employee_id
         FROM support_messages sm
         JOIN support_tickets st ON st.id = sm.ticket_id AND st.company_id = sm.company_id
         WHERE sm.id = ? AND sm.company_id = ?`
      )
      .get(msgId, auth.companyId) as
      | { attachment_path: string | null; attachment_name: string | null; is_internal_note: number; employee_id: number }
      | undefined;
    if (!msg?.attachment_path) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }
    const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';
    if (!isAdmin && (msg.employee_id !== auth.employeeId || msg.is_internal_note === 1)) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    sendPrivateFile(req, res, config.storageDir, msg.attachment_path, msg.attachment_name || 'attachment', 'application/octet-stream');
  });

  // ================= ANNOUNCEMENTS =================
  router.get('/announcements', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';
    if (isAdmin && req.query.all === 'true') {
      const announcements = await db
        .prepare(
          `SELECT a.*, COALESCE(e.full_name, u.username, 'Admin') AS author_name
           FROM announcements a
           LEFT JOIN users u ON u.id = a.created_by_user_id AND u.company_id = a.company_id
           LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = a.company_id
           WHERE a.company_id = ?
           ORDER BY a.created_at DESC`
        )
        .all(auth.companyId);
      res.json({ announcements });
      return;
    }

    const now = nowIso();
    const announcements = await db
        .prepare(
        `SELECT a.*,
                CASE WHEN ar.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
         FROM announcements a
         LEFT JOIN announcement_reads ar ON ar.announcement_id = a.id AND ar.user_id = ? AND ar.company_id = a.company_id
         WHERE a.company_id = ? AND (a.status = 'published' OR (a.status = 'scheduled' AND a.publish_at <= ?))
           AND (
             a.target_scope = 'all'
             OR (a.target_scope = 'employees' AND a.target_ids_json LIKE ?)
             OR (a.target_scope = 'departments' AND a.target_ids_json LIKE ?)
           )
         ORDER BY a.created_at DESC`
      )
      .all(auth.userId, auth.companyId, now, `%${auth.employeeId ?? -999}%`, `%${auth.departmentId ?? -999}%`);

    res.json({ announcements });
  });

  router.post('/announcements', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = z
        .object({
          title: z.string().trim().min(2).max(200),
          content: z.string().trim().min(2).max(5000),
          targetScope: z.enum(['all', 'employees', 'departments']).default('all'),
          targetIds: z.array(z.number().int().positive()).default([]),
          status: z.enum(['draft', 'scheduled', 'published', 'archived']).default('published'),
          publishAt: z.string().nullable().optional(),
        })
        .parse(req.body);

      const now = nowIso();
      const r = await db
        .prepare(
          `INSERT INTO announcements (company_id, title, content, target_scope, target_ids_json, status, publish_at, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.auth!.companyId,
          data.title,
          data.content,
          data.targetScope,
          JSON.stringify(data.targetIds),
          data.status,
          data.publishAt || (data.status === 'published' ? now : null),
          req.auth!.userId,
          now,
          now
        );

      if (data.status === 'published') {
        let userIds: number[] = [];
        if (data.targetScope === 'all') {
          userIds = (await db.prepare(`SELECT id FROM users WHERE status = 'active' AND company_id = ?`).all(req.auth!.companyId) as { id: number }[]).map(
            (u) => u.id
          );
        } else if (data.targetScope === 'employees' && data.targetIds.length > 0) {
          userIds = (
            await db.prepare(`SELECT user_id FROM employees WHERE company_id = ? AND id IN (${data.targetIds.join(',')}) AND user_id IS NOT NULL`)
              .all(req.auth!.companyId) as { user_id: number }[]
          ).map((e) => e.user_id);
        } else if (data.targetScope === 'departments' && data.targetIds.length > 0) {
          userIds = (
            await db.prepare(
                `SELECT user_id FROM employees WHERE company_id = ? AND department_id IN (${data.targetIds.join(',')}) AND user_id IS NOT NULL`
              )
              .all(req.auth!.companyId) as { user_id: number }[]
          ).map((e) => e.user_id);
        }
        await notifyUsers(db, userIds, {
          companyId: req.auth!.companyId,
          category: 'announcement',
          title: `Announcement: ${data.title}`,
          message: data.content.slice(0, 140),
          linkUrl: '/employee/notifications',
        });
      }

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ANNOUNCEMENT_CREATED',
        entityType: 'announcement',
        entityId: Number(r.lastInsertRowid),
        details: `Created announcement "${data.title}" (${data.status})`,
        ipAddress: req.ip || '',
      });

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/announcements/:id', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = z
        .object({
          title: z.string().trim().min(2).max(200).optional(),
          content: z.string().trim().min(2).max(5000).optional(),
          status: z.enum(['draft', 'scheduled', 'published', 'archived']).optional(),
          publishAt: z.string().nullable().optional(),
        })
        .parse(req.body);
      await db.prepare(
        `UPDATE announcements
         SET title = COALESCE(?, title), content = COALESCE(?, content), status = COALESCE(?, status), publish_at = COALESCE(?, publish_at), updated_at = ?
         WHERE id = ? AND company_id = ?`
      ).run(data.title ?? null, data.content ?? null, data.status ?? null, data.publishAt ?? null, nowIso(), id, req.auth!.companyId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/announcements/:id', requireAuth, requireStrictAdmin, async (req, res) => {
    await db.prepare(`DELETE FROM announcements WHERE id = ? AND company_id = ?`).run(Number(req.params.id), req.auth!.companyId);
    res.json({ ok: true });
  });

  router.post('/announcements/:id/read', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const ann = await db.prepare(`SELECT id FROM announcements WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId);
    if (!ann) { res.status(404).json({ error: 'Announcement not found' }); return; }
    await db.prepare(`INSERT INTO announcement_reads (company_id, announcement_id, user_id, read_at) VALUES (?, ?, ?, ?) ON CONFLICT (announcement_id, user_id) DO NOTHING`).run(
      req.auth!.companyId,
      id,
      req.auth!.userId,
      nowIso()
    );
    res.json({ ok: true });
  });

  return router;
}
