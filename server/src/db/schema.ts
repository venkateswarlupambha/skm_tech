export const SCHEMA_SQL = `
-- 1. Roles
CREATE TABLE IF NOT EXISTS roles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
);

-- 2. Permissions
CREATE TABLE IF NOT EXISTS permissions (
  id BIGSERIAL PRIMARY KEY,
  resource TEXT NOT NULL,
  action TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  UNIQUE(resource, action)
);

-- 3. Role Permissions
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id BIGINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- 4. Users (authentication accounts)
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role_id BIGINT NOT NULL REFERENCES roles(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended', 'archived')),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TEXT,
  last_logout_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

-- 5. Departments
CREATE TABLE IF NOT EXISTS departments (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  manager_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

-- 6. Employees
CREATE TABLE IF NOT EXISTS employees (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  emergency_contact_name TEXT NOT NULL DEFAULT '',
  emergency_contact_phone TEXT NOT NULL DEFAULT '',
  emergency_contact_relation TEXT NOT NULL DEFAULT '',
  ni_number TEXT NOT NULL DEFAULT '',
  share_code TEXT NOT NULL DEFAULT '',
  passport_number TEXT NOT NULL DEFAULT '',
  passport_expiry_date TEXT,
  right_to_work_status TEXT NOT NULL DEFAULT '',
  visa_type TEXT NOT NULL DEFAULT '',
  visa_expiry_date TEXT,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  job_title TEXT NOT NULL DEFAULT '',
  manager_employee_id BIGINT REFERENCES employees(id) ON DELETE SET NULL,
  employment_type TEXT NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'intern', 'temporary')),
  employment_status TEXT NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'inactive', 'suspended', 'terminated', 'archived')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  onboarding_status TEXT NOT NULL DEFAULT 'pending' CHECK (onboarding_status IN ('pending', 'in_progress', 'completed', 'on_hold')),
  profile_photo_path TEXT,
  verification_status TEXT NOT NULL DEFAULT 'not_submitted' CHECK (verification_status IN ('not_submitted', 'submitted', 'pending_review', 'verified', 'rejected', 'requires_info', 'expired')),
  admin_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_employees_dept ON employees(department_id);
CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(employment_status);
CREATE INDEX IF NOT EXISTS idx_employees_manager ON employees(manager_employee_id);

-- 7. Employment History
CREATE TABLE IF NOT EXISTS employment_history (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('hired', 'promoted', 'transferred', 'suspended', 'deactivated', 'terminated', 'archived', 'rehired', 'reactivated', 'updated')),
  effective_date TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  previous_data_json TEXT,
  new_data_json TEXT,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_emp_history_emp ON employment_history(employee_id);

-- 8. Onboarding Checklist Templates
CREATE TABLE IF NOT EXISTS onboarding_checklist_templates (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

-- 9. Employee Onboarding Items
CREATE TABLE IF NOT EXISTS employee_onboarding_items (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  template_id BIGINT REFERENCES onboarding_checklist_templates(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  completed_at TEXT,
  notes TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_onboarding_emp ON employee_onboarding_items(employee_id);

-- 10. Sessions
CREATE TABLE IF NOT EXISTS sessions (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  device_info TEXT NOT NULL DEFAULT '',
  login_event_id BIGINT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  terminated_at TEXT,
  termination_reason TEXT NOT NULL DEFAULT 'active' CHECK (termination_reason IN ('active', 'manual_logout', 'session_expired', 'admin_terminated', 'password_reset'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

-- 11. Login Events & Authentication Tracking
CREATE TABLE IF NOT EXISTS login_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  employee_id BIGINT REFERENCES employees(id) ON DELETE SET NULL,
  identifier_attempted TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('login_success', 'login_failed', 'logout_manual', 'session_expired', 'session_terminated', 'account_locked', 'account_disabled')),
  auth_method TEXT NOT NULL DEFAULT 'password',
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  device_info TEXT NOT NULL DEFAULT '',
  session_id BIGINT REFERENCES sessions(id) ON DELETE SET NULL,
  failure_reason TEXT NOT NULL DEFAULT '',
  login_at TEXT,
  logout_at TEXT,
  duration_seconds INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_events_user ON login_events(user_id);
CREATE INDEX IF NOT EXISTS idx_login_events_emp ON login_events(employee_id);
CREATE INDEX IF NOT EXISTS idx_login_events_created ON login_events(created_at);
CREATE INDEX IF NOT EXISTS idx_login_events_type ON login_events(event_type);

-- 12. Expected Login Rules (separate from attendance)
CREATE TABLE IF NOT EXISTS expected_login_rules (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  department_id BIGINT REFERENCES departments(id) ON DELETE CASCADE,
  employee_id BIGINT REFERENCES employees(id) ON DELETE CASCADE,
  expected_by_time TEXT NOT NULL DEFAULT '09:30',
  require_during_shift BOOLEAN NOT NULL DEFAULT FALSE,
  days_of_week_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

-- 13. Shift Types
CREATE TABLE IF NOT EXISTS shift_types (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 60,
  color TEXT NOT NULL DEFAULT '#2563eb',
  description TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

-- 14. Recurring Shift Rules
CREATE TABLE IF NOT EXISTS recurring_shift_rules (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  shift_type_id BIGINT NOT NULL REFERENCES shift_types(id),
  employee_id BIGINT REFERENCES employees(id) ON DELETE CASCADE,
  department_id BIGINT REFERENCES departments(id) ON DELETE CASCADE,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'fortnightly', 'monthly', 'custom')),
  interval_value INTEGER NOT NULL DEFAULT 1,
  days_of_week_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
  day_of_month INTEGER,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  excluded_dates_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

-- 15. Shift Assignments
CREATE TABLE IF NOT EXISTS shift_assignments (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  shift_type_id BIGINT NOT NULL REFERENCES shift_types(id),
  recurring_rule_id BIGINT REFERENCES recurring_shift_rules(id) ON DELETE SET NULL,
  shift_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 60,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  is_override INTEGER NOT NULL DEFAULT 0,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shifts_emp_date ON shift_assignments(employee_id, shift_date);
CREATE INDEX IF NOT EXISTS idx_shifts_date ON shift_assignments(shift_date);

-- 16. Employee Availability
CREATE TABLE IF NOT EXISTS employee_availability (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  day_of_week INTEGER,
  specific_date TEXT,
  is_available INTEGER NOT NULL DEFAULT 1,
  preferred_start_time TEXT,
  preferred_end_time TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_availability_emp ON employee_availability(employee_id);

-- 17. Shift Swaps
CREATE TABLE IF NOT EXISTS shift_swaps (
  id BIGSERIAL PRIMARY KEY,
  requester_employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  requester_shift_id BIGINT NOT NULL REFERENCES shift_assignments(id) ON DELETE CASCADE,
  target_employee_id BIGINT REFERENCES employees(id) ON DELETE SET NULL,
  target_shift_id BIGINT REFERENCES shift_assignments(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 18. Attendance Records
CREATE TABLE IF NOT EXISTS attendance_records (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  attendance_date TEXT NOT NULL,
  shift_assignment_id BIGINT REFERENCES shift_assignments(id) ON DELETE SET NULL,
  clock_in_at TEXT,
  clock_out_at TEXT,
  status TEXT NOT NULL DEFAULT 'clocked_in' CHECK (status IN ('clocked_in', 'on_break', 'clocked_out', 'late', 'early_departure', 'incomplete', 'absent', 'holiday', 'on_leave')),
  late_minutes INTEGER NOT NULL DEFAULT 0,
  early_departure_minutes INTEGER NOT NULL DEFAULT 0,
  total_work_minutes INTEGER NOT NULL DEFAULT 0,
  total_break_minutes INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  record_source TEXT NOT NULL DEFAULT 'web_portal' CHECK (record_source IN ('web_portal', 'admin_manual', 'timesheet_import')),
  notes TEXT NOT NULL DEFAULT '',
  is_corrected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_att_emp_date ON attendance_records(employee_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_att_date ON attendance_records(attendance_date);

-- 19. Attendance Breaks
CREATE TABLE IF NOT EXISTS attendance_breaks (
  id BIGSERIAL PRIMARY KEY,
  attendance_id BIGINT NOT NULL REFERENCES attendance_records(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  break_start_at TEXT NOT NULL,
  break_end_at TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  break_type TEXT NOT NULL DEFAULT 'regular',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_breaks_att ON attendance_breaks(attendance_id);

-- 20. Attendance Corrections (preserves original record & audit history)
CREATE TABLE IF NOT EXISTS attendance_corrections (
  id BIGSERIAL PRIMARY KEY,
  attendance_id BIGINT REFERENCES attendance_records(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  attendance_date TEXT NOT NULL,
  requested_by_user_id BIGINT NOT NULL REFERENCES users(id),
  original_clock_in TEXT,
  original_clock_out TEXT,
  original_breaks_json TEXT,
  proposed_clock_in TEXT,
  proposed_clock_out TEXT,
  proposed_break_minutes INTEGER,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- 21. Timesheet Imports
CREATE TABLE IF NOT EXISTS timesheet_imports (
  id BIGSERIAL PRIMARY KEY,
  filename TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  file_type TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  skipped_rows INTEGER NOT NULL DEFAULT 0,
  updated_rows INTEGER NOT NULL DEFAULT 0,
  error_rows INTEGER NOT NULL DEFAULT 0,
  conflict_mode TEXT NOT NULL DEFAULT 'skip' CHECK (conflict_mode IN ('skip', 'update', 'merge')),
  column_mapping_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'completed', 'failed')),
  imported_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

-- 22. Timesheet Import Errors & Warnings
CREATE TABLE IF NOT EXISTS timesheet_import_errors (
  id BIGSERIAL PRIMARY KEY,
  import_id BIGINT NOT NULL REFERENCES timesheet_imports(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('error', 'warning')),
  message TEXT NOT NULL,
  raw_row_json TEXT NOT NULL DEFAULT '{}'
);

-- 23. Leave Types
CREATE TABLE IF NOT EXISTS leave_types (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  default_annual_allowance INTEGER NOT NULL DEFAULT 20,
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  requires_approval BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

-- 24. Leave Requests
CREATE TABLE IF NOT EXISTS leave_requests (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type_id BIGINT NOT NULL REFERENCES leave_types(id),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  total_days REAL NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leave_emp ON leave_requests(employee_id);
CREATE INDEX IF NOT EXISTS idx_leave_dates ON leave_requests(start_date, end_date);

-- 25. Holidays
CREATE TABLE IF NOT EXISTS holidays (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  holiday_date TEXT NOT NULL,
  holiday_type TEXT NOT NULL DEFAULT 'company' CHECK (holiday_type IN ('company', 'public', 'employee')),
  employee_id BIGINT REFERENCES employees(id) ON DELETE CASCADE,
  department_id BIGINT REFERENCES departments(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_holidays_date ON holidays(holiday_date);

-- 26. Tasks
CREATE TABLE IF NOT EXISTS tasks (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'to_do' CHECK (status IN ('to_do', 'in_progress', 'pending', 'completed', 'overdue', 'cancelled')),
  due_date TEXT,
  reminder_at TEXT,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  attachment_path TEXT,
  attachment_name TEXT,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);

-- 27. Task Assignments
CREATE TABLE IF NOT EXISTS task_assignments (
  task_id BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (task_id, employee_id)
);

-- 28. Task Comments
CREATE TABLE IF NOT EXISTS task_comments (
  id BIGSERIAL PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment TEXT NOT NULL,
  attachment_path TEXT,
  attachment_name TEXT,
  created_at TEXT NOT NULL
);

-- 29. Document Categories
CREATE TABLE IF NOT EXISTS document_categories (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  requires_verification INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);

-- 30. Documents
CREATE TABLE IF NOT EXISTS documents (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  category_id BIGINT REFERENCES document_categories(id) ON DELETE SET NULL,
  folder_name TEXT NOT NULL DEFAULT 'General',
  owner_employee_id BIGINT REFERENCES employees(id) ON DELETE CASCADE,
  scope TEXT NOT NULL DEFAULT 'employee' CHECK (scope IN ('company', 'employee', 'supporting', 'policy', 'contract', 'certificate', 'other')),
  original_filename TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  expiry_date TEXT,
  document_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  is_private INTEGER NOT NULL DEFAULT 1,
  verification_status TEXT NOT NULL DEFAULT 'not_submitted' CHECK (verification_status IN ('not_submitted', 'submitted', 'pending_review', 'verified', 'rejected', 'requires_info', 'expired')),
  verified_at TEXT,
  verified_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  verification_source TEXT NOT NULL DEFAULT '',
  verification_notes TEXT NOT NULL DEFAULT '',
  uploaded_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_docs_owner ON documents(owner_employee_id);
CREATE INDEX IF NOT EXISTS idx_docs_verif ON documents(verification_status);
-- Historical/backdated documents: document_date is the date the document
-- belongs to (can be years in the past), created_at is when it was uploaded.
ALTER TABLE documents ADD COLUMN IF NOT EXISTS document_date TEXT;
CREATE INDEX IF NOT EXISTS idx_docs_document_date ON documents(document_date);

-- 31. Document Verification History (immutable audit trail)
CREATE TABLE IF NOT EXISTS document_verification_history (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  verification_source TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  verified_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_doc_verif_hist_doc ON document_verification_history(document_id);

-- 32. Payslips
CREATE TABLE IF NOT EXISTS payslips (
  id BIGSERIAL PRIMARY KEY,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  pay_month INTEGER NOT NULL CHECK (pay_month BETWEEN 1 AND 12),
  pay_year INTEGER NOT NULL CHECK (pay_year BETWEEN 2000 AND 2100),
  title TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'official' CHECK (status IN ('official', 'employee_submitted', 'reviewed', 'rejected')),
  is_official BOOLEAN NOT NULL DEFAULT TRUE,
  delivery_status TEXT NOT NULL DEFAULT 'assigned' CHECK (delivery_status IN ('assigned', 'viewed', 'downloaded')),
  viewed_at TEXT,
  downloaded_at TEXT,
  uploaded_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payslips_emp_period ON payslips(employee_id, pay_year, pay_month);

-- 33. Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'system',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  link_url TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user_read ON notifications(user_id, is_read);

-- 34. Support Tickets
CREATE TABLE IF NOT EXISTS support_tickets (
  id BIGSERIAL PRIMARY KEY,
  ticket_number TEXT NOT NULL UNIQUE,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'General',
  subject TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_for_employee', 'waiting_for_admin', 'resolved', 'closed')),
  assigned_to_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_support_emp ON support_tickets(employee_id);
CREATE INDEX IF NOT EXISTS idx_support_status ON support_tickets(status);

-- 35. Support Messages
CREATE TABLE IF NOT EXISTS support_messages (
  id BIGSERIAL PRIMARY KEY,
  ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,
  attachment_path TEXT,
  attachment_name TEXT,
  created_at TEXT NOT NULL
);

-- 36. Announcements
CREATE TABLE IF NOT EXISTS announcements (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  target_scope TEXT NOT NULL DEFAULT 'all' CHECK (target_scope IN ('all', 'employees', 'departments')),
  target_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
  publish_at TEXT,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 37. Announcement Reads
CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);

-- 38. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL DEFAULT 'System',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  previous_value_json TEXT,
  new_value_json TEXT,
  reason TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_user_id);

-- 39. Account Invites / Password-Reset Links (single-use, expiring, hashed)
CREATE TABLE IF NOT EXISTS account_invites (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id BIGINT REFERENCES employees(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('invite', 'password_reset')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invites_user ON account_invites(user_id, purpose);

-- 40. Application Settings
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);

-- Phase 2: probation tracking (used by reminders + approvals)
ALTER TABLE employees ADD COLUMN IF NOT EXISTS probation_end_date TEXT;
CREATE INDEX IF NOT EXISTS idx_employees_probation ON employees(probation_end_date);

-- 41. Job Openings (recruitment)
CREATE TABLE IF NOT EXISTS job_openings (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  location TEXT NOT NULL DEFAULT '',
  employment_type TEXT NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time', 'part_time', 'contract', 'intern', 'temporary')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'on_hold', 'filled', 'closed')),
  openings_count INTEGER NOT NULL DEFAULT 1,
  salary_min_gbp REAL,
  salary_max_gbp REAL,
  description TEXT NOT NULL DEFAULT '',
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_openings_status ON job_openings(status);

-- 42. Candidates (interview pipeline)
CREATE TABLE IF NOT EXISTS candidates (
  id BIGSERIAL PRIMARY KEY,
  opening_id BIGINT REFERENCES job_openings(id) ON DELETE SET NULL,
  department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  job_title TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'applied' CHECK (stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')),
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  salary_expectation_gbp REAL,
  notice_period TEXT NOT NULL DEFAULT '',
  right_to_work_notes TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  converted_employee_id BIGINT REFERENCES employees(id) ON DELETE SET NULL,
  stage_changed_at TEXT NOT NULL,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_candidates_stage ON candidates(stage);
CREATE INDEX IF NOT EXISTS idx_candidates_opening ON candidates(opening_id);
CREATE INDEX IF NOT EXISTS idx_candidates_dept ON candidates(department_id);

-- 43. Candidate Interviews
CREATE TABLE IF NOT EXISTS candidate_interviews (
  id BIGSERIAL PRIMARY KEY,
  candidate_id BIGINT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Interview',
  interview_type TEXT NOT NULL DEFAULT 'video' CHECK (interview_type IN ('phone', 'video', 'in_person', 'assessment', 'other')),
  scheduled_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 60,
  location_or_link TEXT NOT NULL DEFAULT '',
  interviewers TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show')),
  feedback TEXT NOT NULL DEFAULT '',
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_interviews_candidate ON candidate_interviews(candidate_id);
CREATE INDEX IF NOT EXISTS idx_interviews_when ON candidate_interviews(scheduled_at);

-- 44. Candidate Notes / Feedback Trail
CREATE TABLE IF NOT EXISTS candidate_notes (
  id BIGSERIAL PRIMARY KEY,
  candidate_id BIGINT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  author_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_candidate_notes_candidate ON candidate_notes(candidate_id);

-- 45. Document Acceptances (typed-name acceptance record with audit trail;
-- this is NOT a qualified electronic signature)
CREATE TABLE IF NOT EXISTS document_acceptances (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  typed_name TEXT NOT NULL,
  statement TEXT NOT NULL,
  document_title TEXT NOT NULL DEFAULT '',
  document_version INTEGER NOT NULL DEFAULT 1,
  ip_address TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  accepted_at TEXT NOT NULL,
  UNIQUE(document_id, employee_id, document_version)
);
CREATE INDEX IF NOT EXISTS idx_acceptances_employee ON document_acceptances(employee_id);

-- 46. Reminder Log (dedupe for RTW/visa/passport/probation/document reminders)
CREATE TABLE IF NOT EXISTS reminder_log (
  id BIGSERIAL PRIMARY KEY,
  reminder_type TEXT NOT NULL,
  employee_id BIGINT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  due_date TEXT NOT NULL,
  window_days INTEGER NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email',
  status TEXT NOT NULL DEFAULT 'sent',
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(reminder_type, employee_id, due_date, window_days)
);
CREATE INDEX IF NOT EXISTS idx_reminder_log_employee ON reminder_log(employee_id);

-- 47. Historical Import Runs (audit of CSV imports)
CREATE TABLE IF NOT EXISTS employee_import_runs (
  id BIGSERIAL PRIMARY KEY,
  filename TEXT NOT NULL DEFAULT 'pasted.csv',
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  skipped_rows INTEGER NOT NULL DEFAULT 0,
  error_rows INTEGER NOT NULL DEFAULT 0,
  create_accounts BOOLEAN NOT NULL DEFAULT FALSE,
  report_json TEXT NOT NULL DEFAULT '{}',
  imported_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
`;
