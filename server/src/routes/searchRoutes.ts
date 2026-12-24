import { Router } from 'express';
import { DB } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';

export function createSearchRoutes(db: DB): Router {
  const router = Router();

  router.get('/', requireAuth, async (req, res, next) => {
    try {
      const qRaw = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (qRaw.length < 2) { res.json({ results: [] }); return; }
      const q = `%${qRaw.toLowerCase()}%`;
      const limit = 8;
      const isAdmin = ['owner','admin','manager','super_admin'].includes(req.auth!.roleName);
      const companyId = req.auth!.companyId;
      const results: Array<Record<string, unknown>> = [];

      if (isAdmin) {
        const emps = await db.prepare(
          `SELECT id, full_name, employee_code, email, job_title FROM employees
           WHERE company_id = ? AND (LOWER(full_name) LIKE ? OR LOWER(employee_code) LIKE ? OR LOWER(email) LIKE ? OR LOWER(COALESCE(job_title,'')) LIKE ?)
           ORDER BY full_name LIMIT ?`
        ).all(companyId,q,q,q,q,limit) as any[];
        for (const e of emps) results.push({ type:'employee', id:e.id, title:e.full_name, subtitle:`${e.employee_code} • ${e.email}`, url:`/admin/employees/${e.id}` });

        const docs = await db.prepare(
          `SELECT d.id, d.title, d.scope, e.full_name as employee_name FROM documents d
           LEFT JOIN employees e ON e.id=d.owner_employee_id AND e.company_id = d.company_id
           WHERE d.company_id = ? AND (LOWER(d.title) LIKE ? OR LOWER(COALESCE(d.original_filename,'')) LIKE ?)
           ORDER BY d.created_at DESC LIMIT ?`
        ).all(companyId,q,q,limit) as any[];
        for (const d of docs) results.push({ type:'document', id:d.id, title:d.title, subtitle:d.employee_name ? `${d.scope} • ${d.employee_name}` : d.scope, url:'/admin/documents' });

        const tasks = await db.prepare(
          `SELECT t.id, t.title, t.status, e.full_name as employee_name FROM task_assignments ta
           JOIN tasks t ON t.id=ta.task_id JOIN employees e ON e.id=ta.employee_id
           WHERE t.company_id = ? AND LOWER(t.title) LIKE ? ORDER BY t.created_at DESC LIMIT ?`
        ).all(companyId,q,limit) as any[];
        for (const t of tasks) results.push({ type:'task', id:t.id, title:t.title, subtitle:`${t.employee_name} • ${t.status}`, url:'/admin/tasks' });
      } else {
        const empId = req.auth!.employeeId;
        if (empId) {
          const myDocs = await db.prepare(
            `SELECT id, title, scope FROM documents WHERE company_id=? AND (owner_employee_id=? OR scope='company') AND (LOWER(title) LIKE ? OR LOWER(COALESCE(original_filename,'')) LIKE ?) ORDER BY created_at DESC LIMIT ?`
          ).all(companyId,empId,q,q,limit) as any[];
          for (const d of myDocs) results.push({ type:'document', id:d.id, title:d.title, subtitle:d.scope, url:'/employee/documents' });

          const myTasks = await db.prepare(
            `SELECT t.id,t.title,t.status FROM task_assignments ta JOIN tasks t ON t.id=ta.task_id WHERE t.company_id=? AND ta.employee_id=? AND LOWER(t.title) LIKE ? ORDER BY t.created_at DESC LIMIT ?`
          ).all(companyId,empId,q,limit) as any[];
          for (const t of myTasks) results.push({ type:'task', id:t.id, title:t.title, subtitle:t.status, url:'/employee/tasks' });
        }
      }

      res.json({ results: results.slice(0, 12) });
    } catch (err) { next(err); }
  });

  return router;
}
