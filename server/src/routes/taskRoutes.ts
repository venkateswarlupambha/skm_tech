import { Router } from 'express';
import { z } from 'zod';
import { DB, withTransaction } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { nowIso } from '../config/timezone.js';
import {
  getManagedEmployeeScope,
  isAdminRole,
  requireAdmin,
  requireAuth,
  requirePermission,
} from '../middleware/auth.js';
import {
  createUploadMiddleware,
  getRelativeStoragePath,
  sendPrivateFile,
} from '../storage/fileStorage.js';
import { recordAudit } from '../services/auditService.js';
import { notifyAdmins, notifyUsers } from '../services/notificationService.js';

const bulkTaskSchema = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format'),
    assigneeIds: z.array(z.number().int().positive()).min(1, 'Select at least one employee'),
    tasks: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(200),
          description: z.string().max(4000).optional().default(''),
          priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
          dueDate: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD')
            .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid due date')
            .nullable()
            .optional(),
        })
      )
      .min(1, 'Add at least one task')
      .max(100, 'A maximum of 100 tasks can be created at once'),
  })
  .superRefine((data, ctx) => {
    data.tasks.forEach((task, index) => {
      if (task.dueDate && !task.dueDate.startsWith(data.month)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tasks', index, 'dueDate'],
          message: `Due date must be in ${data.month}`,
        });
      }
    });
  });

export function createTaskRoutes(db: DB, config: AppConfig): Router {
  const router = Router();
  const uploadAttachment = createUploadMiddleware(config.storageDir, 'attachments', 15 * 1024 * 1024);

  async function hydrateTasks(rows: Array<Record<string, unknown> & { id: number }>) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id).join(',');
    const assignees = await db
        .prepare(
        `SELECT ta.task_id, e.id AS employee_id, e.full_name, e.employee_code, e.user_id
         FROM task_assignments ta
         JOIN employees e ON e.id = ta.employee_id AND e.company_id = ta.company_id
         WHERE ta.task_id IN (${ids})`
      )
      .all() as Array<{ task_id: number; employee_id: number; full_name: string; employee_code: string; user_id: number | null }>;

    const comments = await db
        .prepare(
        `SELECT tc.*, COALESCE(e.full_name, u.username) AS author_name
         FROM task_comments tc
         JOIN users u ON u.id = tc.user_id AND u.company_id = tc.company_id
         LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = tc.company_id
         WHERE tc.task_id IN (${ids})
         ORDER BY tc.created_at ASC`
      )
      .all() as Array<{ task_id: number }>;

    return rows.map((t) => ({
      ...t,
      assignees: assignees.filter((a) => a.task_id === t.id),
      comments: comments.filter((c) => c.task_id === t.id),
    }));
  }

  // Employee: my tasks
  router.get('/me', requireAuth, async (req, res) => {
    const auth = req.auth!;
    if (!auth.employeeId) {
      res.json({ tasks: [] });
      return;
    }
    const rows = await db
        .prepare(
        `SELECT t.*, d.name AS department_name
         FROM tasks t
         JOIN task_assignments ta ON ta.task_id = t.id
         LEFT JOIN departments d ON d.id = t.department_id AND d.company_id = t.company_id
         WHERE t.company_id = ? AND ta.employee_id = ?
         ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END ASC, t.due_date ASC, t.id DESC`
      )
      .all(auth.companyId, auth.employeeId) as Array<Record<string, unknown> & { id: number }>;

    res.json({ tasks: await hydrateTasks(rows) });
  });

  // Admin: list all tasks
  router.get('/', requireAuth, requireAdmin, requirePermission('tasks', 'view'), async (req, res) => {
    const auth = req.auth!;
    const scope = await getManagedEmployeeScope(db, auth);
    const { status, priority, employeeId, departmentId } = req.query;

    const conditions = ['t.company_id = ?'];
    const params: (string | number)[] = [auth.companyId];
    if (status && typeof status === 'string' && status !== 'all') {
      conditions.push('t.status = ?');
      params.push(status);
    }
    if (priority && typeof priority === 'string' && priority !== 'all') {
      conditions.push('t.priority = ?');
      params.push(priority);
    }
    if (departmentId && Number(departmentId) > 0) {
      conditions.push('t.department_id = ?');
      params.push(Number(departmentId));
    }
    if (employeeId && Number(employeeId) > 0) {
      conditions.push(`EXISTS (SELECT 1 FROM task_assignments ta WHERE ta.task_id = t.id AND ta.employee_id = ?)`);
      params.push(Number(employeeId));
    }
    if (scope) {
      conditions.push(
        `EXISTS (SELECT 1 FROM task_assignments ta WHERE ta.task_id = t.id AND ta.employee_id IN (${scope.length ? scope.join(',') : -1}))`
      );
    }

    const rows = await db
        .prepare(
        `SELECT t.*, d.name AS department_name, COALESCE(ce.full_name, cu.username, 'System') AS created_by_name
         FROM tasks t
         LEFT JOIN departments d ON d.id = t.department_id
         LEFT JOIN users cu ON cu.id = t.created_by_user_id
         LEFT JOIN employees ce ON ce.user_id = cu.id
         WHERE ${conditions.join(' AND ')}
         ORDER BY t.created_at DESC`
      )
      .all(...params) as Array<Record<string, unknown> & { id: number }>;

    res.json({ tasks: await hydrateTasks(rows) });
  });

  // Admin: create task & assign to employees or department team
  router.post('/', requireAuth, requireAdmin, requirePermission('tasks', 'create'), uploadAttachment.single('attachment'), async (req, res, next) => {
    try {
      const parsedBody = {
        ...req.body,
        departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
        assigneeIds:
          typeof req.body.assigneeIds === 'string'
            ? JSON.parse(req.body.assigneeIds || '[]')
            : req.body.assigneeIds || [],
      };
      const data = z
        .object({
          title: z.string().trim().min(2).max(200),
          description: z.string().max(4000).optional().default(''),
          priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
          status: z.enum(['to_do', 'in_progress', 'pending', 'completed', 'overdue', 'cancelled']).default('to_do'),
          dueDate: z.string().nullable().optional(),
          reminderAt: z.string().nullable().optional(),
          departmentId: z.number().int().positive().nullable().optional(),
          assigneeIds: z.array(z.number().int().positive()).default([]),
        })
        .parse(parsedBody);

      let empIds = data.assigneeIds;
      if (empIds.length === 0 && data.departmentId) {
        empIds = (
          await db.prepare(`SELECT id FROM employees WHERE company_id = ? AND department_id = ? AND employment_status = 'active'`)
            .all(req.auth!.companyId, data.departmentId) as { id: number }[]
        ).map((e) => e.id);
      }
      if (empIds.length > 0) {
        const inCompany = await db.prepare(
          `SELECT id FROM employees WHERE company_id = ? AND id IN (${empIds.map(() => '?').join(',')})`
        ).all(req.auth!.companyId, ...empIds) as { id: number }[];
        if (inCompany.length !== new Set(empIds).size) {
          res.status(400).json({ error: 'One or more assignees are not in your company' });
          return;
        }
      }
      if (data.departmentId) {
        const dept = await db.prepare(`SELECT id FROM departments WHERE id = ? AND company_id = ?`).get(data.departmentId, req.auth!.companyId);
        if (!dept) { res.status(400).json({ error: 'Department not found in your company' }); return; }
      }

      const now = nowIso();
      const attachmentPath = req.file ? getRelativeStoragePath(config.storageDir, req.file.path) : null;
      const attachmentName = req.file ? req.file.originalname : null;

      const taskId = await withTransaction(db, async (db) => {
        const r = await db
        .prepare(
            `INSERT INTO tasks (company_id, title, description, priority, status, due_date, reminder_at, department_id, attachment_path, attachment_name, created_by_user_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.auth!.companyId,
            data.title,
            data.description,
            data.priority,
            data.status,
            data.dueDate || null,
            data.reminderAt || null,
            data.departmentId ?? null,
            attachmentPath,
            attachmentName,
            req.auth!.userId,
            now,
            now
          );
        const tid = Number(r.lastInsertRowid);
        const insAss = await db.prepare(`INSERT INTO task_assignments (company_id, task_id, employee_id, assigned_at) VALUES (?, ?, ?, ?) ON CONFLICT (task_id, employee_id) DO NOTHING`);
        for (const eid of empIds) {
          await insAss.run(req.auth!.companyId, tid, eid, now);
        }

        if (empIds.length > 0) {
          const users = await db
        .prepare(`SELECT user_id FROM employees WHERE company_id = ? AND id IN (${empIds.join(',')}) AND user_id IS NOT NULL`)
            .all(req.auth!.companyId) as { user_id: number }[];
          await notifyUsers(
            db,
            users.map((u) => u.user_id),
            {
              companyId: req.auth!.companyId,
              category: 'task',
              title: 'New Task Assigned',
              message: `You were assigned "${data.title}" (${data.priority} priority).`,
              linkUrl: '/employee/tasks',
            }
          );
        }

        await recordAudit(db, {
          actorUserId: req.auth!.userId,
          action: 'TASK_CREATED',
          entityType: 'task',
          entityId: tid,
          details: `Created task "${data.title}" for ${empIds.length} assignee(s)`,
          ipAddress: req.ip || '',
        });
        return tid;
      });

      res.status(201).json({ id: taskId });
    } catch (err) {
      next(err);
    }
  });

  // Admin: create several monthly tasks at once for the selected employees
  router.post('/bulk', requireAuth, requireAdmin, requirePermission('tasks', 'create'), async (req, res, next) => {
    try {
      const parsed = bulkTaskSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.path[0] === 'tasks' && typeof issue.path[1] === 'number'
              ? `Row ${issue.path[1] + 1}: ${issue.message}`
              : issue.message,
          })),
        });
        return;
      }

      const data = parsed.data;
      const auth = req.auth!;
      const empIds = [...new Set(data.assigneeIds)];
      const scope = await getManagedEmployeeScope(db, auth);
      if (scope && empIds.some((id) => !scope.includes(id))) {
        res.status(403).json({ error: 'Access denied to one or more selected employees' });
        return;
      }

      const placeholders = empIds.map(() => '?').join(',');
      const active = await db
        .prepare(`SELECT id FROM employees WHERE company_id = ? AND id IN (${placeholders}) AND employment_status = 'active'`)
        .all(auth.companyId, ...empIds) as { id: number }[];
      if (active.length !== empIds.length) {
        const found = new Set(active.map((e) => e.id));
        res.status(400).json({ error: `Unknown or inactive employee(s): ${empIds.filter((id) => !found.has(id)).join(', ')}` });
        return;
      }

      const [year, month] = data.month.split('-').map(Number);
      const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      const now = nowIso();

      const ids = await withTransaction(db, async (tx) => {
        const created: number[] = [];
        const insTask = tx.prepare(
          `INSERT INTO tasks (company_id, title, description, priority, status, due_date, department_id, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'to_do', ?, ?, ?, ?, ?)`
        );
        const insAssignment = tx.prepare(
          `INSERT INTO task_assignments (company_id, task_id, employee_id, assigned_at) VALUES (?, ?, ?, ?) ON CONFLICT (task_id, employee_id) DO NOTHING`
        );

        for (const task of data.tasks) {
          const result = await insTask.run(
            auth.companyId,
            task.title,
            task.description,
            task.priority,
            task.dueDate || lastDay,
            null,
            auth.userId,
            now,
            now
          );
          const taskId = Number(result.lastInsertRowid);
          for (const empId of empIds) {
            await insAssignment.run(auth.companyId, taskId, empId, now);
          }
          created.push(taskId);
          await recordAudit(tx, {
            actorUserId: auth.userId,
            action: 'TASK_CREATED',
            entityType: 'task',
            entityId: taskId,
            details: `Bulk created task "${task.title}" for ${empIds.length} assignee(s) in ${data.month}`,
            ipAddress: req.ip || '',
          });
        }

        const users = await tx
          .prepare(`SELECT DISTINCT user_id FROM employees WHERE company_id = ? AND id IN (${placeholders}) AND user_id IS NOT NULL`)
          .all(auth.companyId, ...empIds) as { user_id: number }[];
        await notifyUsers(tx, users.map((u) => u.user_id), {
          companyId: auth.companyId,
          category: 'task',
          title: 'Monthly Tasks Assigned',
          message: `You were assigned ${created.length} task${created.length === 1 ? '' : 's'} for ${data.month}.`,
          linkUrl: '/employee/tasks',
        });
        return created;
      });

      res.status(201).json({ createdCount: ids.length, ids, month: data.month, assigneeCount: empIds.length });
    } catch (err) {
      next(err);
    }
  });

  // Update task (Admin full edit; Employee permitted status update on assigned tasks)
  router.put('/:id', requireAuth, async (req, res, next) => {
    try {
      const taskId = Number(req.params.id);
      const auth = req.auth!;
      const task = await db.prepare(`SELECT * FROM tasks WHERE id = ? AND company_id = ?`).get(taskId, auth.companyId) as
        | { id: number; title: string; status: string }
        | undefined;
      if (!task) {
        res.status(404).json({ error: 'Task not found' });
        return;
      }

      const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';
      if (!isAdmin) {
        const assigned = await db
        .prepare(`SELECT 1 FROM task_assignments WHERE task_id = ? AND employee_id = ? AND company_id = ?`)
          .get(taskId, auth.employeeId ?? -1, auth.companyId);
        if (!assigned) {
          res.status(403).json({ error: 'Access denied to this task' });
          return;
        }
        const { status } = z
          .object({ status: z.enum(['to_do', 'in_progress', 'pending', 'completed']) })
          .parse(req.body);
        await db.prepare(`UPDATE tasks SET status = ?, updated_at = ? WHERE id = ? AND company_id = ?`).run(status, nowIso(), taskId, auth.companyId);

        await notifyAdmins(db, {
          category: 'task',
          title: 'Task Status Updated',
          message: `${auth.fullName} marked "${task.title}" as ${status.replace('_', ' ')}.`,
          linkUrl: '/admin/tasks',
        }, auth.companyId);

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'TASK_STATUS_UPDATED',
          entityType: 'task',
          entityId: taskId,
          details: `Employee updated task "${task.title}" status to ${status}`,
          ipAddress: req.ip || '',
        });

        res.json({ ok: true });
        return;
      }

      const data = z
        .object({
          title: z.string().trim().min(2).max(200).optional(),
          description: z.string().max(4000).optional(),
          priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
          status: z.enum(['to_do', 'in_progress', 'pending', 'completed', 'overdue', 'cancelled']).optional(),
          dueDate: z.string().nullable().optional(),
          assigneeIds: z.array(z.number().int().positive()).optional(),
        })
        .parse(req.body);

      const now = nowIso();
      await withTransaction(db, async (db) => {
        await db.prepare(
          `UPDATE tasks SET
            title = COALESCE(?, title),
            description = COALESCE(?, description),
            priority = COALESCE(?, priority),
            status = COALESCE(?, status),
            due_date = ?,
            updated_at = ?
           WHERE id = ? AND company_id = ?`
        ).run(
          data.title ?? null,
          data.description ?? null,
          data.priority ?? null,
          data.status ?? null,
          data.dueDate !== undefined ? data.dueDate : null,
          now,
          taskId,
          auth.companyId
        );

        if (data.assigneeIds) {
          const inCompany = data.assigneeIds.length === 0 ? [] : await db.prepare(
            `SELECT id FROM employees WHERE company_id = ? AND id IN (${data.assigneeIds.map(() => '?').join(',')})`
          ).all(auth.companyId, ...data.assigneeIds) as { id: number }[];
          if (inCompany.length !== new Set(data.assigneeIds).size) {
            throw Object.assign(new Error('One or more assignees are not in your company'), { status: 400 });
          }
          await db.prepare(`DELETE FROM task_assignments WHERE task_id = ? AND company_id = ?`).run(taskId, auth.companyId);
          const ins = await db.prepare(`INSERT INTO task_assignments (company_id, task_id, employee_id, assigned_at) VALUES (?, ?, ?, ?) ON CONFLICT (task_id, employee_id) DO NOTHING`);
          for (const eid of data.assigneeIds) await ins.run(auth.companyId, taskId, eid, now);
        }

        const users = await db
        .prepare(
            `SELECT e.user_id FROM task_assignments ta
             JOIN employees e ON e.id = ta.employee_id AND e.company_id = ta.company_id
             WHERE ta.task_id = ? AND ta.company_id = ? AND e.user_id IS NOT NULL`
          )
          .all(taskId, auth.companyId) as { user_id: number }[];
        await notifyUsers(
          db,
          users.map((u) => u.user_id),
          {
            companyId: auth.companyId,
            category: 'task',
            title: 'Task Updated',
            message: `Task "${data.title || task.title}" was updated.`,
            linkUrl: '/employee/tasks',
          }
        );

        await recordAudit(db, {
          actorUserId: auth.userId,
          action: 'TASK_UPDATED',
          entityType: 'task',
          entityId: taskId,
          details: `Admin updated task #${taskId}`,
          newValue: data,
          ipAddress: req.ip || '',
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Add comment / upload task file
  router.post('/:id/comments', requireAuth, uploadAttachment.single('attachment'), async (req, res, next) => {
    try {
      const taskId = Number(req.params.id);
      const auth = req.auth!;
      const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';
      const taskRow = await db.prepare(`SELECT id FROM tasks WHERE id = ? AND company_id = ?`).get(taskId, auth.companyId);
      if (!taskRow) { res.status(404).json({ error: 'Task not found' }); return; }
      if (!isAdmin) {
        const assigned = await db
        .prepare(`SELECT 1 FROM task_assignments WHERE task_id = ? AND employee_id = ? AND company_id = ?`)
          .get(taskId, auth.employeeId ?? -1, auth.companyId);
        if (!assigned) {
          res.status(403).json({ error: 'Access denied' });
          return;
        }
      }
      const { comment } = z.object({ comment: z.string().trim().min(1).max(2000) }).parse(req.body);
      const attPath = req.file ? getRelativeStoragePath(config.storageDir, req.file.path) : null;
      const attName = req.file ? req.file.originalname : null;
      await db.prepare(
        `INSERT INTO task_comments (company_id, task_id, user_id, comment, attachment_path, attachment_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(auth.companyId, taskId, auth.userId, comment, attPath, attName, nowIso());
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Download task or comment attachment securely
  router.get('/attachment/:commentOrTask/:id', requireAuth, async (req, res) => {
    const type = req.params.commentOrTask;
    const id = Number(req.params.id);
    const auth = req.auth!;
    const isAdmin = isAdminRole(auth.roleName) || auth.roleName === 'manager';

    if (type === 'task') {
      const task = await db.prepare(`SELECT id, attachment_path, attachment_name FROM tasks WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
        | { id: number; attachment_path: string | null; attachment_name: string | null }
        | undefined;
      if (!task?.attachment_path) {
        res.status(404).json({ error: 'Attachment not found' });
        return;
      }
      if (!isAdmin) {
        const assigned = await db
        .prepare(`SELECT 1 FROM task_assignments WHERE task_id = ? AND employee_id = ? AND company_id = ?`)
          .get(task.id, auth.employeeId ?? -1, auth.companyId);
        if (!assigned) {
          res.status(403).json({ error: 'Access denied' });
          return;
        }
      }
      sendPrivateFile(req, res, config.storageDir, task.attachment_path, task.attachment_name || 'attachment', 'application/octet-stream');
      return;
    }

    const comment = await db.prepare(`SELECT task_id, attachment_path, attachment_name FROM task_comments WHERE id = ? AND company_id = ?`).get(id, auth.companyId) as
      | { task_id: number; attachment_path: string | null; attachment_name: string | null }
      | undefined;
    if (!comment?.attachment_path) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }
    if (!isAdmin) {
      const assigned = await db
        .prepare(`SELECT 1 FROM task_assignments WHERE task_id = ? AND employee_id = ? AND company_id = ?`)
        .get(comment.task_id, auth.employeeId ?? -1, auth.companyId);
      if (!assigned) {
        res.status(403).json({ error: 'Access denied' });
        return;
      }
    }
    sendPrivateFile(req, res, config.storageDir, comment.attachment_path, comment.attachment_name || 'attachment', 'application/octet-stream');
  });

  router.delete('/:id', requireAuth, requireAdmin, requirePermission('tasks', 'delete'), async (req, res) => {
    const id = Number(req.params.id);
    await db.prepare(`DELETE FROM tasks WHERE id = ? AND company_id = ?`).run(id, req.auth!.companyId);
    await recordAudit(db, {
      actorUserId: req.auth!.userId,
      action: 'TASK_DELETED',
      entityType: 'task',
      entityId: id,
      details: `Deleted task #${id}`,
      ipAddress: req.ip || '',
    });
    res.json({ ok: true });
  });

  return router;
}
