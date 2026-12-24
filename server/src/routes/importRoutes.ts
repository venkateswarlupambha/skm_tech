import { Router } from 'express';
import { z } from 'zod';
import { DB } from '../db/database.js';
import { requireAuth, requireStrictAdmin } from '../middleware/auth.js';
import {
  IMPORT_TEMPLATE_CSV, commitEmployeeImport, previewEmployeeImport,
} from '../services/employeeImportService.js';

const importSchema = z.object({
  csvText: z.string().min(1).max(5_000_000),
  filename: z.string().trim().max(200).optional().default('pasted.csv'),
  createAccounts: z.boolean().optional().default(false),
  rejectOnAnyError: z.boolean().optional().default(false),
});

export function createImportRoutes(db: DB): Router {
  const router = Router();

  router.get('/employees/template', requireAuth, requireStrictAdmin, (_req, res) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="employee-import-template.csv"');
    res.send(IMPORT_TEMPLATE_CSV);
  });

  // Dry-run: validate every row, report errors/warnings, import nothing.
  router.post('/employees/preview', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const { csvText } = importSchema.pick({ csvText: true }).parse(req.body);
      res.json({ preview: await previewEmployeeImport(db, csvText, req.auth!.companyId) });
    } catch (err) { next(err); }
  });

  router.post('/employees/commit', requireAuth, requireStrictAdmin, async (req, res, next) => {
    try {
      const data = importSchema.parse(req.body);
      const result = await commitEmployeeImport(db, {
        csvText: data.csvText,
        filename: data.filename,
        createAccounts: data.createAccounts,
        rejectOnAnyError: data.rejectOnAnyError,
        companyId: req.auth!.companyId,
        actorUserId: req.auth!.userId,
        ipAddress: req.ip || '',
      });
      res.status(201).json(result);
    } catch (err) { next(err); }
  });

  router.get('/employees/runs', requireAuth, requireStrictAdmin, async (req, res) => {
    const runs = await db.prepare(
      `SELECT r.*, COALESCE(e.full_name, u.username) AS imported_by_name
       FROM employee_import_runs r
       LEFT JOIN users u ON u.id = r.imported_by_user_id
       LEFT JOIN employees e ON e.user_id = u.id AND e.company_id = r.company_id
       WHERE r.company_id = ?
       ORDER BY r.created_at DESC LIMIT 50`
    ).all(req.auth!.companyId);
    res.json({ runs });
  });

  return router;
}
