import { Router } from 'express';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import {
  isAdminRole,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
} from '../middleware/auth.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  removeStoredFile,
  sendPrivateFile,
} from '../storage/fileStorage.js';
import { getSetting } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser } from '../services/notificationService.js';

export function createPayslipRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadPayslip = createUploadMiddleware(config.storageDir, 'payslips', 15 * 1024 * 1024);

  // Employee: list ONLY own official payslips (and own submitted docs)
  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    if (!auth.employeeId) {
      res.json({ payslips: [], allowEmployeeUpload: false });
      return;
    }
    const { year, month } = req.query;
    const conditions = ['company_id = ?', 'employee_id = ?'];
    const params: (string | number)[] = [auth.companyId, auth.employeeId];
    if (year && Number(year) > 0) {
      conditions.push('pay_year = ?');
      params.push(Number(year));
    }
    if (month && Number(month) > 0) {
      conditions.push('pay_month = ?');
      params.push(Number(month));
    }

    const payslips = await db
        .prepare(
        `SELECT id, employee_id, pay_month, pay_year, title, original_filename, file_size, notes,
                status, is_official, delivery_status, viewed_at, downloaded_at, created_at
         FROM payslips
         WHERE ${conditions.join(' AND ')}
         ORDER BY pay_year DESC, pay_month DESC, id DESC`
      )
      .all(...params);

    const allowEmployeeUpload = Boolean(await getSetting(db, 'allow_employee_payslip_upload', false, auth.companyId));
    res.json({ payslips, allowEmployeeUpload });
  });

  // Employee: optional payslip-related upload for Admin review (if enabled)
  router.post('/me/upload', requireAuth, uploadPayslip.single('file'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const enabled = Boolean(await getSetting(db, 'allow_employee_payslip_upload', false, auth.companyId));
      if (!enabled) {
        res.status(403).json({ error: 'Employee payslip uploads are disabled by Administrator' });
        return;
      }
      if (!auth.employeeId || !req.file) {
        res.status(400).json({ error: 'File and employee profile required' });
        return;
      }
      const payMonth = Math.min(12, Math.max(1, Number(req.body.payMonth || new Date().getUTCMonth() + 1)));
      const payYear = Math.min(2100, Math.max(2000, Number(req.body.payYear || new Date().getUTCFullYear())));
      const title = (req.body.title || req.file.originalname).slice(0, 200);
      const relPath = getRelativeStoragePath(config.storageDir, req.file.path);
      const now = nowIso();

      const r = await db
        .prepare(
          `INSERT INTO payslips (
            company_id, employee_id, pay_month, pay_year, title, original_filename, stored_path, mime_type, file_size,
            notes, status, is_official, delivery_status, uploaded_by_user_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'employee_submitted', 0, 'assigned', ?, ?, ?)`
        )
        .run(
          auth.companyId,
          auth.employeeId,
          payMonth,
          payYear,
          title,
          req.file.originalname,
          relPath,
          req.file.mimetype || 'application/pdf',
          req.file.size,
          (req.body.notes || '').slice(0, 1000),
          auth.userId,
          now,
          now
        );

      await notifyAdmins(db, {
        category: 'payslip',
        title: 'Employee Payslip Document Submitted',
        message: `${auth.fullName} uploaded a payslip-related document for review.`,
        linkUrl: '/admin/payslips',
      }, auth.companyId);

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Admin ONLY: list all payslips (Managers & other employees cannot view salaries unless strictly Admin)
  router.get('/', requireAuth, requireStrictAdmin, requirePermission('payslips', 'view'), async (req, res) => {
    const { employeeId, year, month, status } = req.query;
    const conditions = ['p.company_id = ?'];
    const params: (string | number)[] = [req.auth!.companyId];
    if (employeeId && Number(employeeId) > 0) {
      conditions.push('p.employee_id = ?');
      params.push(Number(employeeId));
    }
    if (year && Number(year) > 0) {
      conditions.push('p.pay_year = ?');
      params.push(Number(year));
    }
    if (month && Number(month) > 0) {
      conditions.push('p.pay_month = ?');
      params.push(Number(month));
    }
    if (status && typeof status === 'string' && status !== 'all') {
      conditions.push('p.status = ?');
      params.push(status);
    }

    const payslips = await db
        .prepare(
        `SELECT p.*, e.full_name AS employee_name, e.employee_code, d.name AS department_name
         FROM payslips p
         JOIN employees e ON e.id = p.employee_id AND e.company_id = p.company_id
         LEFT JOIN departments d ON d.id = e.department_id AND d.company_id = p.company_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY p.pay_year DESC, p.pay_month DESC, p.created_at DESC`
      )
      .all(...params);

    res.json({ payslips });
  });

  // Admin: upload individual or bulk PDF payslips
  router.post('/upload', requireAuth, requireStrictAdmin, requirePermission('payslips', 'upload'), uploadPayslip.array('files', 50), async (req, res, next) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Please select at least one payslip PDF' });
        return;
      }

      const payMonth = Number(req.body.payMonth);
      const payYear = Number(req.body.payYear);
      if (!(payMonth >= 1 && payMonth <= 12) || !(payYear >= 2000 && payYear <= 2100)) {
        res.status(400).json({ error: 'Valid pay month (1-12) and year are required' });
        return;
      }

      const singleEmployeeId = req.body.employeeId ? Number(req.body.employeeId) : null;
      const bulkAssignments = req.body.assignments ? (JSON.parse(req.body.assignments) as Record<string, number>) : {};
      const notes = (req.body.notes || '').slice(0, 1000);
      const now = nowIso();

      const allEmployees = await db.prepare(`SELECT id, user_id, employee_code, full_name FROM employees WHERE company_id = ?`).all(req.auth!.companyId) as Array<{
        id: number;
        user_id: number | null;
        employee_code: string;
        full_name: string;
      }>;

      const createdIds: number[] = [];
      const unmatched: string[] = [];

      await withTransaction(db, async (db) => {
        for (const f of files) {
          let empId = singleEmployeeId || bulkAssignments[f.originalname] || null;
          if (!empId) {
            // Auto-match by employee code in filename e.g. EMP-0002_2026_11.pdf
            const matched = allEmployees.find((e) =>
              f.originalname.toLowerCase().includes(e.employee_code.toLowerCase())
            );
            empId = matched?.id ?? null;
          }

          if (!empId) {
            removeStoredFile(config.storageDir, getRelativeStoragePath(config.storageDir, f.path));
            unmatched.push(f.originalname);
            continue;
          }

          const emp = allEmployees.find((e) => e.id === empId);
          if (!emp) {
            removeStoredFile(config.storageDir, getRelativeStoragePath(config.storageDir, f.path));
            unmatched.push(f.originalname);
            continue;
          }
          const title =
            files.length === 1 && req.body.title
              ? String(req.body.title).slice(0, 200)
              : `Payslip ${String(payMonth).padStart(2, '0')}/${payYear} - ${emp?.full_name || f.originalname}`;
          const relPath = getRelativeStoragePath(config.storageDir, f.path);

          const r = await db
        .prepare(
              `INSERT INTO payslips (
                company_id, employee_id, pay_month, pay_year, title, original_filename, stored_path, mime_type, file_size,
                notes, status, is_official, delivery_status, uploaded_by_user_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'official', TRUE, 'assigned', ?, ?, ?)`
            )
            .run(
              req.auth!.companyId,
              empId,
              payMonth,
              payYear,
              title,
              f.originalname,
              relPath,
              f.mimetype || 'application/pdf',
              f.size,
              notes,
              req.auth!.userId,
              now,
              now
            );
          createdIds.push(Number(r.lastInsertRowid));

          if (emp?.user_id) {
            await notifyUser(db, {
              userId: emp.user_id,
              category: 'payslip',
              title: 'New Payslip Available',
              message: `Your payslip for ${String(payMonth).padStart(2, '0')}/${payYear} is now available.`,
              linkUrl: '/employee/payslips',
            });
          }
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'PAYSLIPS_UPLOADED',
          entityType: 'payslip',
          entityId: createdIds.join(','),
          details: `Uploaded ${createdIds.length} official payslip(s) for ${payMonth}/${payYear}`,
          ipAddress: req.ip || '',
        });
      });

      if (createdIds.length === 0 && unmatched.length > 0) {
        res.status(400).json({
          error: `Could not match uploaded file(s) to any employee: ${unmatched.join(', ')}. Include employee code in filename or select an employee.`,
        });
        return;
      }

      res.status(201).json({ createdIds, unmatched });
    } catch (err) {
      next(err);
    }
  });

  // Admin: replace payslip or review employee-submitted doc
  router.put('/:id', requireAuth, requireStrictAdmin, uploadPayslip.single('file'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const p = await db.prepare(`SELECT * FROM payslips WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { id: number; stored_path: string; employee_id: number }
        | undefined;
      if (!p) {
        res.status(404).json({ error: 'Payslip not found' });
        return;
      }

      const now = nowIso();
      let newPath = p.stored_path;
      let newName: string | null = null;
      let newSize: number | null = null;
      if (req.file) {
        removeStoredFile(config.storageDir, p.stored_path);
        newPath = getRelativeStoragePath(config.storageDir, req.file.path);
        newName = req.file.originalname;
        newSize = req.file.size;
      }

      await db.prepare(
        `UPDATE payslips SET
          title = COALESCE(?, title),
          notes = COALESCE(?, notes),
          status = COALESCE(?, status),
          is_official = COALESCE(?, is_official),
          stored_path = ?,
          original_filename = COALESCE(?, original_filename),
          file_size = COALESCE(?, file_size),
          updated_at = ?
         WHERE id = ? AND company_id = ?`
      ).run(
        req.body.title || null,
        req.body.notes ?? null,
        req.body.status || null,
        req.body.isOfficial !== undefined ? (req.body.isOfficial ? 1 : 0) : null,
        newPath,
        newName,
        newSize,
        now,
        id,
        req.auth!.companyId
      );

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'PAYSLIP_UPDATED',
        entityType: 'payslip',
        entityId: id,
        details: `Admin updated payslip #${id}`,
        ipAddress: req.ip || '',
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Protected private payslip download (strictly owner OR Admin)
  router.get('/:id/download', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const auth = req.auth!;
    const p = await db.prepare(`SELECT * FROM payslips WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
      | {
          id: number;
          employee_id: number;
          stored_path: string;
          original_filename: string;
          mime_type: string;
          viewed_at: string | null;
          downloaded_at: string | null;
        }
      | undefined;
    if (!p) {
      res.status(404).json({ error: 'Payslip not found' });
      return;
    }

    const isOwner = auth.employeeId !== null && auth.employeeId === p.employee_id;
    const isAdmin = isAdminRole(auth.roleName);
    if (!isOwner && !isAdmin) {
      res.status(403).json({ error: 'Access denied: you cannot access another employee payslip' });
      return;
    }

    const inline = req.query.inline === 'true';
    const now = nowIso();
    if (isOwner) {
      if (inline && !p.viewed_at) {
        await db.prepare(`UPDATE payslips SET viewed_at = ?, delivery_status = 'viewed' WHERE id = ? AND company_id = ?`).run(now, id, auth.companyId);
      } else if (!inline) {
        await db.prepare(
          `UPDATE payslips SET viewed_at = COALESCE(viewed_at, ?), downloaded_at = ?, delivery_status = 'downloaded' WHERE id = ? AND company_id = ?`
        ).run(now, now, id, auth.companyId);
      }
    }

    sendPrivateFile(req, res, config.storageDir, p.stored_path, p.original_filename, p.mime_type, inline);
  });

  router.delete('/:id', requireAuth, requireStrictAdmin, requirePermission('payslips', 'delete'), async (req, res) => {
    const id = Number(req.params.id);
    const p = await db.prepare(`SELECT title, stored_path, employee_id FROM payslips WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
      | { title: string; stored_path: string; employee_id: number }
      | undefined;
    if (!p) {
      res.status(404).json({ error: 'Payslip not found' });
      return;
    }
    removeStoredFile(config.storageDir, p.stored_path);
    await db.prepare(`DELETE FROM payslips WHERE id = ? AND company_id = ?`).run(id, req.auth!.companyId);
    await recordAudit(db, {
      actorUserId: req.auth!.userId,
      action: 'PAYSLIP_DELETED',
      entityType: 'payslip',
      entityId: id,
      details: `Deleted payslip "${p.title}" (employee #${p.employee_id})`,
      ipAddress: req.ip || '',
    });
    res.json({ ok: true });
  });

  return router;
}
