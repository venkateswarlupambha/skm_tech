import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { DB } from './db/database.js';
import { AppConfig } from './config/env.js';
import { authenticateSession, csrfOriginCheck } from './middleware/auth.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createDashboardRoutes } from './routes/dashboardRoutes.js';
import { createEmployeeRoutes } from './routes/employeeRoutes.js';
import { createLoginActivityRoutes } from './routes/loginActivityRoutes.js';
import { createAttendanceRoutes } from './routes/attendanceRoutes.js';
import { createShiftRoutes } from './routes/shiftRoutes.js';
import { createTimesheetRoutes } from './routes/timesheetRoutes.js';
import { createLeaveRoutes } from './routes/leaveRoutes.js';
import { createTaskRoutes } from './routes/taskRoutes.js';
import { createDocumentRoutes } from './routes/documentRoutes.js';
import { createPayslipRoutes } from './routes/payslipRoutes.js';
import { createCommunicationRoutes } from './routes/communicationRoutes.js';
import { createReportRoutes } from './routes/reportRoutes.js';
import { createAdminRoutes } from './routes/adminRoutes.js';
import { createSearchRoutes } from './routes/searchRoutes.js';
import { createHiringRoutes } from './routes/hiringRoutes.js';
import { createImportRoutes } from './routes/importRoutes.js';
import { createCompanyRoutes } from './routes/companyRoutes.js';
import { createBillingRoutes } from './routes/billingRoutes.js';
import { createPlatformSupportRoutes } from './routes/platformSupportRoutes.js';
import { requireFeature } from './services/featureService.js';

export function createApp(db: DB, config: AppConfig) {
  const app = express();

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin: config.appOrigin,
      credentials: true,
    })
  );
  app.use(cookieParser());
  // Stripe webhook needs the raw body for signature verification; mount its
  // raw parser (and route) before the JSON parser / CSRF / session auth.
  app.use('/api/billing/webhook', express.raw({ type: 'application/json', limit: '5mb' }));
  app.use('/api/billing', createBillingRoutes(db, config));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(csrfOriginCheck(config.appOrigin));
  app.use(authenticateSession(db, config));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRoutes(db, config));
  app.use('/api/dashboard', createDashboardRoutes(db));
  app.use('/api/employees', createEmployeeRoutes(db, config));
  app.use('/api/login-activity', createLoginActivityRoutes(db));
  app.use('/api/attendance', requireFeature(db, 'attendance'), createAttendanceRoutes(db));
  app.use('/api/shifts', requireFeature(db, 'rota'), createShiftRoutes(db));
  app.use('/api/timesheets', requireFeature(db, 'timesheets'), createTimesheetRoutes(db, config));
  app.use('/api/leave', requireFeature(db, 'leave'), createLeaveRoutes(db));
  app.use('/api/tasks', requireFeature(db, 'tasks'), createTaskRoutes(db, config));
  app.use('/api/documents', requireFeature(db, 'documents'), createDocumentRoutes(db, config));
  app.use('/api/payslips', requireFeature(db, 'payslips'), createPayslipRoutes(db, config));
  // Settings Centre feature gates for sub-paths of shared routers.
  app.use('/api/comms/support', requireFeature(db, 'support'));
  app.use('/api/comms/announcements', requireFeature(db, 'announcements'));
  app.use('/api/support', requireFeature(db, 'support'));
  app.use('/api/comms', createCommunicationRoutes(db, config));
  app.use('/api/reports', requireFeature(db, 'reports'), createReportRoutes(db));
  app.use('/api/admin', createAdminRoutes(db, config));
  app.use('/api/search', createSearchRoutes(db));
  app.use('/api/hiring', requireFeature(db, 'hiring'), createHiringRoutes(db, config));
  app.use('/api/imports', createImportRoutes(db));
  app.use('/api/company', createCompanyRoutes(db, config));
  app.use('/api', createPlatformSupportRoutes(db, config));

  // Serve built frontend in production
  const clientDistDir = path.resolve(process.cwd(), 'dist/client');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(createErrorHandler(db));
  return app;
}
