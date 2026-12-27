import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import {
  canAccessEmployee,
  isAdminRole,
  requireAdmin,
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
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUser } from '../services/notificationService.js';

function validDocumentDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  return year >= 1950 && year <= 2100 ? value : null;
}

export function createDocumentRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadDoc = createUploadMiddleware(config.storageDir, 'documents', 25 * 1024 * 1024);

  // Document Categories
  router.get('/categories', requireAuth, async (req, res) => {
    const categories = await db.prepare(`SELECT * FROM document_categories WHERE company_id = ? AND is_active = TRUE ORDER BY id ASC`).all(req.auth!.companyId);
    res.json({ categories });
  });

  router.post('/categories', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(100),
          description: z.string().max(400).optional().default(''),
          requiresVerification: z.boolean().default(false),
        })
        .parse(req.body);
      const r = await db
        .prepare(
          `INSERT INTO document_categories (company_id, name, description, requires_verification, is_active, created_at)
           VALUES (?, ?, ?, ?, TRUE, ?)`
        )
        .run(req.auth!.companyId, data.name, data.description, data.requiresVerification ? 1 : 0, nowIso());
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  // Employee: view own documents + public company/policy documents ONLY
  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    const docs = await db
        .prepare(
        `SELECT d.*, dc.name AS category_name,
                (SELECT MAX(a.accepted_at) FROM document_acceptances a
                  WHERE a.document_id = d.id AND a.employee_id = ? AND a.document_version = d.version) AS accepted_at
         FROM documents d
         LEFT JOIN document_categories dc ON dc.id = d.category_id AND dc.company_id = d.company_id
         WHERE d.company_id = ? AND (d.owner_employee_id = ?
            OR (d.scope IN ('company', 'policy') AND d.is_private = 0))
         ORDER BY COALESCE(d.document_date, substr(d.created_at,1,10)) DESC, d.created_at DESC`
      )
      .all(auth.employeeId ?? -1, auth.companyId, auth.employeeId ?? -1);
    res.json({ documents: docs });
  });

  // Employee: upload supporting document (private by default, visible only to employee & authorised admins)
  router.post('/me/upload', requireAuth, uploadDoc.array('files', 10), async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.employeeId) {
        res.status(400).json({ error: 'Employee profile required' });
        return;
      }
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'At least one file is required' });
        return;
      }
      const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      if (categoryId) {
        const cat = await db.prepare(`SELECT id FROM document_categories WHERE id = ? AND company_id = ?`).get(categoryId, auth.companyId);
        if (!cat) { res.status(400).json({ error: 'Document category not found in your company' }); return; }
      }
      const folderName = (req.body.folderName || 'Supporting Documents').slice(0, 100);
      const notes = (req.body.notes || '').slice(0, 1000);
      const expiryDate = req.body.expiryDate || null;
      const documentDate = validDocumentDate(req.body.documentDate) || nowIso().slice(0, 10);
      const now = nowIso();

      const ids: number[] = [];
      await withTransaction(db, async (db) => {
        for (const f of files) {
          const title = (req.body.title || f.originalname).slice(0, 200);
          const relPath = getRelativeStoragePath(config.storageDir, f.path);
          const r = await db
        .prepare(
              `INSERT INTO documents (
                company_id, title, category_id, folder_name, owner_employee_id, scope,
                original_filename, stored_path, mime_type, file_size, version,
                expiry_date, document_date, notes, is_private, verification_status, uploaded_by_user_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, 'supporting', ?, ?, ?, ?, 1, ?, ?, ?, 1, 'submitted', ?, ?, ?)`
            )
            .run(
              auth.companyId,
              title,
              categoryId,
              folderName,
              auth.employeeId,
              f.originalname,
              relPath,
              f.mimetype || 'application/octet-stream',
              f.size,
              expiryDate,
              documentDate,
              notes,
              auth.userId,
              now,
              now
            );
          const docId = Number(r.lastInsertRowid);
          ids.push(docId);

          await db.prepare(
            `INSERT INTO document_verification_history (
              company_id, document_id, version, previous_status, new_status, verification_source, notes, verified_by_user_id, verified_at, created_at
            ) VALUES (?, ?, 1, 'not_submitted', 'submitted', 'Employee Upload', 'Submitted for admin review', ?, ?, ?)`
          ).run(auth.companyId, docId, auth.userId, now, now);
        }

        await db.prepare(`UPDATE employees SET verification_status = 'submitted', updated_at = ? WHERE id = ? AND company_id = ?`).run(
          now,
          auth.employeeId,
          auth.companyId
        );

        await notifyAdmins(db, {
          category: 'document',
          title: 'Supporting Document Submitted',
          message: `${auth.fullName} uploaded ${files.length} document(s) for verification.`,
          linkUrl: '/admin/verification',
        }, auth.companyId);

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'DOCUMENT_UPLOADED_EMPLOYEE',
          entityType: 'document',
          entityId: ids.join(','),
          details: `Employee uploaded ${files.length} supporting document(s)`,
          ipAddress: req.ip || '',
        });
      });

      res.status(201).json({ ids });
    } catch (err) {
      next(err);
    }
  });

  // Admin: list all documents
  router.get('/', requireAuth, requireAdmin, requirePermission('documents', 'view'), async (req, res) => {
    const { scope, verificationStatus, categoryId, employeeId, folder, search, year } = req.query;
    const conditions = ['d.company_id = ?'];
    const params: (string | number)[] = [req.auth!.companyId];

    if (scope && typeof scope === 'string' && scope !== 'all') {
      conditions.push('d.scope = ?');
      params.push(scope);
    }
    if (verificationStatus && typeof verificationStatus === 'string' && verificationStatus !== 'all') {
      conditions.push('d.verification_status = ?');
      params.push(verificationStatus);
    }
    if (categoryId && Number(categoryId) > 0) {
      conditions.push('d.category_id = ?');
      params.push(Number(categoryId));
    }
    if (employeeId && Number(employeeId) > 0) {
      conditions.push('d.owner_employee_id = ?');
      params.push(Number(employeeId));
    }
    if (folder && typeof folder === 'string' && folder !== 'all') {
      conditions.push('d.folder_name = ?');
      params.push(folder);
    }
    if (year && Number(year) >= 1950 && Number(year) <= 2100) {
      conditions.push(`substr(COALESCE(d.document_date, d.created_at), 1, 4) = ?`);
      params.push(String(Number(year)));
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(d.title LIKE ? OR d.original_filename LIKE ? OR e.full_name LIKE ?)`);
      params.push(q, q, q);
    }

    const documents = await db
        .prepare(
        `SELECT d.*, dc.name AS category_name, e.full_name AS employee_name, e.employee_code,
                COALESCE(ve.full_name, vu.username) AS verified_by_name,
                COALESCE(ue.full_name, uu.username) AS uploaded_by_name
         FROM documents d
         LEFT JOIN document_categories dc ON dc.id = d.category_id
         LEFT JOIN employees e ON e.id = d.owner_employee_id
         LEFT JOIN users vu ON vu.id = d.verified_by_user_id
         LEFT JOIN employees ve ON ve.user_id = vu.id
         LEFT JOIN users uu ON uu.id = d.uploaded_by_user_id
         LEFT JOIN employees ue ON ue.user_id = uu.id
         WHERE ${conditions.join(' AND ')}
         ORDER BY COALESCE(d.document_date, substr(d.created_at,1,10)) DESC, d.created_at DESC`
      )
      .all(...params);

    res.json({ documents });
  });

  // Admin: upload single or multiple documents (company, policy, contract, employee, certificate, supporting, other)
  router.post('/upload', requireAuth, requireAdmin, requirePermission('documents', 'upload'), uploadDoc.array('files', 20), async (req, res, next) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Please select at least one file to upload' });
        return;
      }
      const scope = z
        .enum(['company', 'employee', 'supporting', 'policy', 'contract', 'certificate', 'other'])
        .parse(req.body.scope || 'employee');
      const ownerEmployeeId = req.body.ownerEmployeeId ? Number(req.body.ownerEmployeeId) : null;
      const categoryId = req.body.categoryId ? Number(req.body.categoryId) : null;
      const folderName = (req.body.folderName || 'General').slice(0, 100);
      const notes = (req.body.notes || '').slice(0, 1000);
      const expiryDate = req.body.expiryDate || null;
      const isPrivate = req.body.isPrivate === 'false' ? 0 : 1;
      // Historical/backdated documents: the date the document belongs to
      // (last year, 3+ years ago, ...) — defaults to today.
      const documentDate = validDocumentDate(req.body.documentDate) || nowIso().slice(0, 10);
      const now = nowIso();
      if (ownerEmployeeId && !(await canAccessEmployee(db, req.auth!, ownerEmployeeId))) {
        res.status(400).json({ error: 'Employee not found in your company' }); return;
      }
      if (categoryId) {
        const cat = await db.prepare(`SELECT id FROM document_categories WHERE id = ? AND company_id = ?`).get(categoryId, req.auth!.companyId);
        if (!cat) { res.status(400).json({ error: 'Document category not found in your company' }); return; }
      }

      const ids: number[] = [];
      await withTransaction(db, async (db) => {
        for (const f of files) {
          const title = (files.length === 1 && req.body.title ? req.body.title : f.originalname).slice(0, 200);
          const relPath = getRelativeStoragePath(config.storageDir, f.path);
          const r = await db
        .prepare(
              `INSERT INTO documents (
                company_id, title, category_id, folder_name, owner_employee_id, scope,
                original_filename, stored_path, mime_type, file_size, version,
                expiry_date, document_date, notes, is_private, verification_status, uploaded_by_user_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 'pending_review', ?, ?, ?)`
            )
            .run(
              req.auth!.companyId,
              title,
              categoryId,
              folderName,
              ownerEmployeeId,
              scope,
              f.originalname,
              relPath,
              f.mimetype || 'application/octet-stream',
              f.size,
              expiryDate,
              documentDate,
              notes,
              isPrivate,
              req.auth!.userId,
              now,
              now
            );
          ids.push(Number(r.lastInsertRowid));
        }

        if (ownerEmployeeId) {
          const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ? AND company_id = ?`).get(ownerEmployeeId, req.auth!.companyId) as
            | { user_id: number | null }
            | undefined;
          if (emp?.user_id && !isPrivate) {
            await notifyUser(db, {
              userId: emp.user_id,
              category: 'document',
              title: 'New Document Added',
              message: `${files.length} document(s) were added to your profile.`,
              linkUrl: '/employee/documents',
            });
          }
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'DOCUMENTS_UPLOADED_ADMIN',
          entityType: 'document',
          entityId: ids.join(','),
          details: `Admin uploaded ${files.length} document(s) (scope: ${scope})`,
          ipAddress: req.ip || '',
        });
      });

      res.status(201).json({ ids });
    } catch (err) {
      next(err);
    }
  });

  // Admin: rename / edit document metadata / replace file
  router.put('/:id', requireAuth, requireAdmin, requirePermission('documents', 'edit'), uploadDoc.single('file'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const doc = await db.prepare(`SELECT * FROM documents WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { id: number; stored_path: string; version: number; title: string; folder_name: string; expiry_date: string | null; document_date: string | null }
        | undefined;
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }

      const now = nowIso();
      let newStoredPath = doc.stored_path;
      let newFilename: string | null = null;
      let newMime: string | null = null;
      let newSize: number | null = null;
      let newVersion = doc.version;

      if (req.file) {
        removeStoredFile(config.storageDir, doc.stored_path);
        newStoredPath = getRelativeStoragePath(config.storageDir, req.file.path);
        newFilename = req.file.originalname;
        newMime = req.file.mimetype || 'application/octet-stream';
        newSize = req.file.size;
        newVersion += 1;
      }

      await db.prepare(
        `UPDATE documents SET
          title = COALESCE(?, title),
          folder_name = COALESCE(?, folder_name),
          notes = COALESCE(?, notes),
          expiry_date = ?,
          document_date = ?,
          category_id = COALESCE(?, category_id),
          is_private = COALESCE(?, is_private),
          stored_path = ?,
          original_filename = COALESCE(?, original_filename),
          mime_type = COALESCE(?, mime_type),
          file_size = COALESCE(?, file_size),
          version = ?,
          updated_at = ?
         WHERE id = ? AND company_id = ?`
      ).run(
        req.body.title || null,
        req.body.folderName || null,
        req.body.notes ?? null,
        req.body.expiryDate !== undefined ? req.body.expiryDate || null : doc.expiry_date,
        req.body.documentDate !== undefined ? validDocumentDate(req.body.documentDate) : doc.document_date,
        req.body.categoryId ? Number(req.body.categoryId) : null,
        req.body.isPrivate !== undefined ? (req.body.isPrivate === 'false' || req.body.isPrivate === false ? 0 : 1) : null,
        newStoredPath,
        newFilename,
        newMime,
        newSize,
        newVersion,
        now,
        id,
        req.auth!.companyId
      );

      await recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: req.file ? 'DOCUMENT_REPLACED' : 'DOCUMENT_UPDATED',
        entityType: 'document',
        entityId: id,
        details: `Updated document #${id} (v${newVersion})`,
        ipAddress: req.ip || '',
      });

      res.json({ ok: true, version: newVersion });
    } catch (err) {
      next(err);
    }
  });

  // Document Verification Workflow (Admin ONLY — employees cannot verify own documents!)
  router.post('/:id/verify', requireAuth, requireStrictAdmin, requirePermission('verification', 'manage'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const data = z
        .object({
          status: z.enum([
            'not_submitted',
            'submitted',
            'pending_review',
            'verified',
            'rejected',
            'requires_info',
            'expired',
          ]),
          verificationSource: z.string().trim().max(200).default('Manual Admin Review'),
          notes: z.string().max(1500).optional().default(''),
          expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        })
        .parse(req.body);

      const doc = await db.prepare(`SELECT * FROM documents WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
        | { id: number; owner_employee_id: number | null; version: number; verification_status: string; title: string }
        | undefined;
      if (!doc) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }

      if (data.status === 'rejected' && !data.notes.trim()) {
        res.status(400).json({ error: 'Verification notes are required when rejecting a document' });
        return;
      }

      const now = nowIso();
      await withTransaction(db, async (db) => {
        // Append immutable verification history record
        await db.prepare(
          `INSERT INTO document_verification_history (
            company_id, document_id, version, previous_status, new_status, verification_source, notes, verified_by_user_id, verified_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          req.auth!.companyId,
          id,
          doc.version,
          doc.verification_status,
          data.status,
          data.verificationSource,
          data.notes,
          req.auth!.userId,
          now,
          now
        );

        await db.prepare(
          `UPDATE documents
           SET verification_status = ?,
               verified_at = ?,
               verified_by_user_id = ?,
               verification_source = ?,
               verification_notes = ?,
               expiry_date = COALESCE(?, expiry_date),
               updated_at = ?
           WHERE id = ? AND company_id = ?`
        ).run(
          data.status,
          now,
          req.auth!.userId,
          data.verificationSource,
          data.notes,
          data.expiryDate ?? null,
          now,
          id,
          req.auth!.companyId
        );

        if (doc.owner_employee_id) {
          // Sync employee overall verification status based on latest supporting docs
          await db.prepare(`UPDATE employees SET verification_status = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(
            data.status,
            now,
            doc.owner_employee_id,
            req.auth!.companyId
          );
          const emp = await db.prepare(`SELECT user_id FROM employees WHERE id = ? AND company_id = ?`).get(doc.owner_employee_id, req.auth!.companyId) as
            | { user_id: number | null }
            | undefined;
          if (emp?.user_id) {
            await notifyUser(db, {
              userId: emp.user_id,
              category: 'verification',
              title: `Document Verification: ${data.status.replace('_', ' ')}`,
              message: `Your document "${doc.title}" status is now ${data.status.replace('_', ' ')}.`,
              linkUrl: '/employee/documents',
            });
          }
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'DOCUMENT_VERIFICATION_UPDATED',
          entityType: 'document',
          entityId: id,
          details: `Document "${doc.title}" changed ${doc.verification_status} -> ${data.status} (${data.verificationSource})`,
          previousValue: { status: doc.verification_status },
          newValue: { status: data.status, source: data.verificationSource },
          reason: data.notes,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true, verifiedAt: now });
    } catch (err) {
      next(err);
    }
  });

  // Get immutable verification history for a document
  router.get('/:id/verification-history', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const doc = await db.prepare(`SELECT owner_employee_id FROM documents WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
      | { owner_employee_id: number | null }
      | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const auth = req.auth!;
    if (!isAdminRole(auth.roleName) && doc.owner_employee_id !== auth.employeeId) {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    const history = await db
        .prepare(
        `SELECT h.*, COALESCE(e.full_name, u.username, 'System') AS verifier_name
         FROM document_verification_history h
         LEFT JOIN users u ON u.id = h.verified_by_user_id
         LEFT JOIN employees e ON e.user_id = u.id
         WHERE h.document_id = ? AND h.company_id = ?
         ORDER BY h.created_at DESC`
      )
      .all(id, req.auth!.companyId);
    res.json({ history });
  });

  // Secure private download/preview (strictly blocks unauthorised employees!)
  router.get('/:id/download', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const auth = req.auth!;
    const doc = await db.prepare(`SELECT * FROM documents WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
      | {
          id: number;
          owner_employee_id: number | null;
          scope: string;
          is_private: number;
          stored_path: string;
          original_filename: string;
          mime_type: string;
        }
      | undefined;

    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    const isPublicCompanyDoc = (doc.scope === 'company' || doc.scope === 'policy') && doc.is_private === 0;
    const isOwner = doc.owner_employee_id !== null && doc.owner_employee_id === auth.employeeId;
    const isAuthorisedAdmin =
      isAdminRole(auth.roleName) ||
      (auth.roleName === 'manager' &&
        doc.owner_employee_id !== null &&
        await canAccessEmployee(db, auth, doc.owner_employee_id));

    if (!isPublicCompanyDoc && !isOwner && !isAuthorisedAdmin) {
      res.status(403).json({ error: 'Access denied to this private document' });
      return;
    }

    const inline = req.query.inline === 'true';
    sendPrivateFile(req, res, config.storageDir, doc.stored_path, doc.original_filename, doc.mime_type, inline);
  });

  // Typed-name acceptance: the employee types their full name to record that
  // they have read and accept a document (e.g. offer letter, policy). This is
  // an auditable acceptance record — NOT a qualified electronic signature.
  router.post('/:id/accept', requireAuth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const auth = req.auth!;
      const data = z.object({
        typedName: z.string().trim().min(2).max(150),
        confirmed: z.literal(true),
      }).parse(req.body);
      if (!auth.employeeId) { res.status(400).json({ error: 'Only an employee account can accept documents' }); return; }
      const doc = await db.prepare(`SELECT * FROM documents WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
        | { id: number; title: string; version: number; owner_employee_id: number | null; scope: string; is_private: number }
        | undefined;
      if (!doc) { res.status(404).json({ error: 'Document not found' }); return; }
      const isOwn = doc.owner_employee_id === auth.employeeId;
      const isPublicCompanyDoc = (doc.scope === 'company' || doc.scope === 'policy') && doc.is_private === 0;
      if (!isOwn && !isPublicCompanyDoc) { res.status(403).json({ error: 'Access denied to this document' }); return; }

      const emp = await db.prepare(`SELECT full_name FROM employees WHERE id = ? AND company_id = ?`).get(auth.employeeId, auth.companyId) as { full_name: string } | undefined;
      const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!emp || normalise(data.typedName) !== normalise(emp.full_name)) {
        res.status(400).json({ error: 'Please type your full name exactly as it appears on your employee record' });
        return;
      }
      const statement = `I, ${data.typedName.trim()}, confirm I have read and accept "${doc.title}" (version ${doc.version}).`;
      const now = nowIso();
      const r = await db.prepare(
        `INSERT INTO document_acceptances (company_id, document_id, employee_id, user_id, typed_name, statement,
           document_title, document_version, ip_address, user_agent, accepted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (document_id, employee_id, document_version) DO NOTHING RETURNING id`
      ).run(auth.companyId, id, auth.employeeId, auth.userId, data.typedName.trim(), statement, doc.title, doc.version,
        req.ip || '', String(req.headers['user-agent'] || '').slice(0, 500), now);
      const alreadyAccepted = !r.lastInsertRowid;
      if (!alreadyAccepted) {
        await recordAudit(db, {
          actorUserId: auth.userId, action: 'DOCUMENT_ACCEPTED', entityType: 'document', entityId: id,
          details: `${emp.full_name} accepted "${doc.title}" (v${doc.version}) by typed-name acceptance`,
          ipAddress: req.ip || '',
        });
        await notifyAdmins(db, {
          category: 'documents', title: 'Document accepted',
          message: `${emp.full_name} accepted "${doc.title}".`, linkUrl: `/admin/employees/${auth.employeeId}`,
        }, auth.companyId);
      }
      res.json({ ok: true, alreadyAccepted, acceptedAt: now, statement });
    } catch (err) { next(err); }
  });

  router.get('/:id/acceptances', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    const auth = req.auth!;
    const doc = await db.prepare(`SELECT owner_employee_id FROM documents WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
      | { owner_employee_id: number | null } | undefined;
    if (!doc) { res.status(404).json({ error: 'Document not found' }); return; }
    const allowed = isAdminRole(auth.roleName)
      || doc.owner_employee_id === auth.employeeId
      || (auth.roleName === 'manager' && doc.owner_employee_id !== null && await canAccessEmployee(db, auth, doc.owner_employee_id));
    if (!allowed) { res.status(403).json({ error: 'Access denied' }); return; }
    const acceptances = await db.prepare(
      `SELECT a.*, e.full_name AS employee_name, e.employee_code
       FROM document_acceptances a JOIN employees e ON e.id = a.employee_id
       WHERE a.document_id = ? AND a.company_id = ? ORDER BY a.accepted_at DESC`
    ).all(id, auth.companyId);
    res.json({ acceptances });
  });

  router.delete('/:id', requireAuth, requireStrictAdmin, requirePermission('documents', 'delete'), async (req, res) => {
    const id = Number(req.params.id);
    const doc = await db.prepare(`SELECT title, stored_path FROM documents WHERE id = ? AND company_id = ?`).get(id, req.auth!.companyId) as
      | { title: string; stored_path: string }
      | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    removeStoredFile(config.storageDir, doc.stored_path);
    await db.prepare(`DELETE FROM documents WHERE id = ? AND company_id = ?`).run(id, req.auth!.companyId);
    await recordAudit(db, {
      actorUserId: req.auth!.userId,
      action: 'DOCUMENT_DELETED',
      entityType: 'document',
      entityId: id,
      details: `Deleted document "${doc.title}"`,
      ipAddress: req.ip || '',
    });
    res.json({ ok: true });
  });

  return router;
}
