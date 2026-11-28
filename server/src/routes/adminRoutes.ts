import { Router } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { isValidTimezone, nowIso } from '../config/timezone.js';
import {
  requireAdmin,
  requireAuth,
  requirePermission,
  requireStrictAdmin,
  requireSuperAdmin,
} from '../middleware/auth.js';
import { getAllSettings, updateSettings } from '../services/settingsService.js';
import { recordAudit } from '../services/auditService.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  sendPrivateFile,
} from '../storage/fileStorage.js';

export function createAdminRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadLogo = createUploadMiddleware(config.storageDir, 'company', 5 * 1024 * 1024);

  // Public branding/settings needed before/after login (no sensitive data!)
  router.get('/public-settings', (_req, res) => {
    const s = getAllSettings(db);
    res.json({
      companyName: s.company_name,
      hasLogo: Boolean(s.company_logo_path),
      timezone: s.timezone,
      dateFormat: s.date_format,
      timeFormat: s.time_format,
      weekStartDay: s.week_start_day,
      calendarMinYear: s.calendar_min_year,
      calendarMaxYear: s.calendar_max_year,
    });
  });

  router.get('/logo', (_req, res) => {
    const s = getAllSettings(db);
    const logoPath = String(s.company_logo_path || '');
    if (!logoPath) {
      res.status(404).json({ error: 'No logo configured' });
      return;
    }
    sendPrivateFile(_req, res, config.storageDir, logoPath, 'company-logo', 'image/png', true);
  });

  // Audit Logs (Admin/Super Admin ONLY; never accessible to ordinary employees)
  router.get('/audit-logs', requireAuth, requireStrictAdmin, requirePermission('audit_logs', 'view'), (req, res) => {
    const { action, entityType, search, startDate, endDate } = req.query;
    const conditions = ['1=1'];
    const params: (string | number)[] = [];

    if (action && typeof action === 'string' && action !== 'all') {
      conditions.push('action = ?');
      params.push(action);
    }
    if (entityType && typeof entityType === 'string' && entityType !== 'all') {
      conditions.push('entity_type = ?');
      params.push(entityType);
    }
    if (startDate && typeof startDate === 'string') {
      conditions.push('substr(created_at, 1, 10) >= ?');
      params.push(startDate);
    }
    if (endDate && typeof endDate === 'string') {
      conditions.push('substr(created_at, 1, 10) <= ?');
      params.push(endDate);
    }
    if (search && typeof search === 'string' && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push(`(actor_name LIKE ? OR action LIKE ? OR details LIKE ? OR entity_id LIKE ?)`);
      params.push(q, q, q, q);
    }

    const logs = db
      .prepare(`SELECT * FROM audit_logs WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC LIMIT 500`)
      .all(...params);
    res.json({ logs });
  });

  // Departments CRUD
  router.get('/departments', requireAuth, (_req, res) => {
    const departments = db
      .prepare(
        `SELECT d.*, COUNT(e.id) AS employee_count
         FROM departments d
         LEFT JOIN employees e ON e.department_id = d.id AND e.employment_status = 'active'
         WHERE d.is_active = 1
         GROUP BY d.id
         ORDER BY d.name ASC`
      )
      .all();
    res.json({ departments });
  });

  router.post('/departments', requireAuth, requireStrictAdmin, (req, res, next) => {
    try {
      const data = z
        .object({
          name: z.string().trim().min(2).max(100),
          code: z.string().trim().min(2).max(20).toUpperCase(),
          description: z.string().max(400).optional().default(''),
        })
        .parse(req.body);
      const r = db
        .prepare(`INSERT INTO departments (name, code, description, is_active, created_at) VALUES (?, ?, ?, 1, ?)`)
        .run(data.name, data.code, data.description, nowIso());
      recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'DEPARTMENT_CREATED',
        entityType: 'department',
        entityId: Number(r.lastInsertRowid),
        details: `Created department "${data.name}" (${data.code})`,
        ipAddress: req.ip || '',
      });
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/departments/:id', requireAuth, requireStrictAdmin, (req, res) => {
    const id = Number(req.params.id);
    db.prepare(`UPDATE departments SET is_active = 0 WHERE id = ?`).run(id);
    res.json({ ok: true });
  });

  // Roles & Permissions
  router.get('/roles', requireAuth, requireAdmin, (_req, res) => {
    const roles = db.prepare(`SELECT * FROM roles ORDER BY id ASC`).all() as Array<Record<string, unknown> & { id: number }>;
    const allPerms = db.prepare(`SELECT * FROM permissions ORDER BY resource ASC, action ASC`).all();
    const mappings = db.prepare(`SELECT role_id, permission_id FROM role_permissions`).all() as Array<{
      role_id: number;
      permission_id: number;
    }>;

    const hydrated = roles.map((r) => ({
      ...r,
      permissionIds: mappings.filter((m) => m.role_id === r.id).map((m) => m.permission_id),
    }));
    res.json({ roles: hydrated, permissions: allPerms });
  });

  router.put('/roles/:id/permissions', requireAuth, requireSuperAdmin, (req, res, next) => {
    try {
      const roleId = Number(req.params.id);
      const { permissionIds } = z.object({ permissionIds: z.array(z.number().int().positive()) }).parse(req.body);
      const role = db.prepare(`SELECT name FROM roles WHERE id = ?`).get(roleId) as { name: string } | undefined;
      if (!role) {
        res.status(404).json({ error: 'Role not found' });
        return;
      }
      if (role.name === 'super_admin') {
        res.status(400).json({ error: 'Super Admin permissions cannot be restricted' });
        return;
      }

      db.prepare(`DELETE FROM role_permissions WHERE role_id = ?`).run(roleId);
      const ins = db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);
      for (const pid of permissionIds) ins.run(roleId, pid);

      recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'ROLE_PERMISSIONS_UPDATED',
        entityType: 'role',
        entityId: roleId,
        details: `Updated permissions for role ${role.name} (${permissionIds.length} permissions)`,
        ipAddress: req.ip || '',
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Application Settings
  router.get('/settings', requireAuth, requireStrictAdmin, requirePermission('settings', 'view'), (_req, res) => {
    res.json({ settings: getAllSettings(db) });
  });

  router.put('/settings', requireAuth, requireStrictAdmin, requirePermission('settings', 'edit'), (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      if (typeof body.timezone === 'string' && !isValidTimezone(body.timezone)) {
        res.status(400).json({ error: 'Invalid IANA timezone identifier' });
        return;
      }
      const prev = getAllSettings(db);
      const updated = updateSettings(db, body, req.auth!.userId);
      recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'SETTINGS_UPDATED',
        entityType: 'settings',
        details: `Updated settings keys: ${Object.keys(body).join(', ')}`,
        previousValue: prev,
        newValue: body,
        ipAddress: req.ip || '',
      });
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/logo', requireAuth, requireStrictAdmin, uploadLogo.single('logo'), (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Logo image file is required' });
        return;
      }
      const relPath = getRelativeStoragePath(config.storageDir, req.file.path);
      updateSettings(db, { company_logo_path: relPath }, req.auth!.userId);
      recordAudit(db, {
        actorUserId: req.auth!.userId,
        action: 'COMPANY_LOGO_UPDATED',
        entityType: 'settings',
        details: 'Updated company logo',
        ipAddress: req.ip || '',
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Database Backup
  router.post('/backup', requireAuth, requireSuperAdmin, (_req, res, next) => {
    try {
      fs.mkdirSync(config.backupDir, { recursive: true });
      const filename = `skm_ems_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
      const destPath = path.join(config.backupDir, filename);
      db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`);
      recordAudit(db, {
        actorUserId: _req.auth!.userId,
        action: 'DATABASE_BACKUP_CREATED',
        entityType: 'system',
        details: `Created database backup ${filename}`,
        ipAddress: _req.ip || '',
      });
      res.json({ ok: true, filename, path: destPath });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
