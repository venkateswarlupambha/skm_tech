/**
 * Help Centre content. Every guide is plain structured data so it is easy to
 * maintain: add an entry here and it appears in search, categories and the
 * role-aware "For you" list automatically.
 */
export type HelpRole = 'owner' | 'admin' | 'manager' | 'employee';

export interface HelpGuide {
  slug: string;
  title: string;
  category: string;
  summary: string;
  /** Who this guide is mainly for. 'all' = everyone. */
  roles: Array<HelpRole | 'all'>;
  keywords: string;
  steps: string[];
  tips: string[];
  link?: { to: string; label: string };
}

export const HELP_CATEGORIES = [
  'Getting started',
  'People & hiring',
  'Time & leave',
  'Documents & pay',
  'Approvals & compliance',
  'Company & billing',
  'My space',
  'Account & security',
] as const;

const g = (guide: HelpGuide): HelpGuide => guide;

export const HELP_GUIDES: HelpGuide[] = [
  // ---------------------------------------------------------- Getting started
  g({
    slug: 'create-your-company',
    title: 'Create your company and start the free trial',
    category: 'Getting started',
    summary: 'Sign up to Teamware as the company owner. You get a 14-day free trial with no card required.',
    roles: ['owner', 'all'],
    keywords: 'signup sign up register trial free create company owner start',
    steps: [
      'On the Teamware home page, choose “Create your company”.',
      'Enter your name, your company name, your work email and a password (at least 8 characters).',
      'Submit the form. Your company workspace is created straight away and you are signed in as the Owner.',
      'UK defaults are set up for you: departments, shift and leave types, document categories, onboarding checklists and England & Wales bank holidays.',
      'Your 14-day free trial starts immediately. You do not need a card until you choose a paid plan.',
    ],
    tips: [
      'Use the email address you want billing and account messages sent to — the Owner receives them.',
      'One account belongs to one company. If you run two companies, use a different email for the second one.',
    ],
    link: { to: '/signup', label: 'Create your company' },
  }),
  g({
    slug: 'first-setup-checklist',
    title: 'First setup: branding, departments and settings',
    category: 'Getting started',
    summary: 'Make the workspace yours: logo, brand colour, company details and working patterns.',
    roles: ['owner', 'admin'],
    keywords: 'setup branding logo colour color settings departments company details first run',
    steps: [
      'Open Settings from the sidebar (Owner/Admin only).',
      'Add your company name, logo and brand colour. The colour is used for buttons and highlights across the whole workspace, and your logo appears in the sidebar.',
      'Check company email, phone, address and website — these appear on offer letters and emails.',
      'Confirm country, currency (GBP), timezone and date format. UK dates are shown as DD/MM/YYYY everywhere.',
      'Review departments and add or rename them so employees and managers line up with your real teams.',
    ],
    tips: [
      'Branding is per company: each company that signs up sees only its own logo and colours.',
      'If the logo looks stretched, upload a square image — it is shown in a rounded square.',
    ],
    link: { to: '/settings', label: 'Open Settings' },
  }),
  g({
    slug: 'finding-your-way-around',
    title: 'Finding your way around (one workspace, no switching)',
    category: 'Getting started',
    summary: 'Everyone uses the same workspace. What you see depends on your role — there is no Admin/Employee switch.',
    roles: ['all'],
    keywords: 'navigation sidebar menu dashboard search switch employee admin my space tour',
    steps: [
      'Sign in once. Owners, admins and managers see company sections (Overview, People, Time & work, Company) in the left sidebar.',
      'Everyone with an employee record — including the owner — also has a “My space” section for their own attendance, leave, documents and payslips.',
      'Use the search bar at the top to find a person, document or task by name and jump straight to it.',
      'The bell icon shows notifications. Your name (top right) opens your profile, billing, password and this Help Centre.',
      'On a phone, use the bottom bar for Home, Approvals/Clock, People/Rota, Tasks and Alerts; the full menu is behind the ☰ button.',
      'New here? Choose “Take the tour” from your profile menu or the Help Centre for a one-minute guided walk-through.',
    ],
    tips: [
      'Employees only ever see their own records. Managers see their department. Admins and the owner see the whole company.',
    ],
    link: { to: '/dashboard', label: 'Go to Dashboard' },
  }),

  // ---------------------------------------------------------- People & hiring
  g({
    slug: 'invite-employees',
    title: 'Invite employees by email (secure set-password link)',
    category: 'People & hiring',
    summary: 'Employees get a secure, expiring link to set their own password. Passwords are never emailed.',
    roles: ['owner', 'admin', 'manager'],
    keywords: 'invite email set password login account onboard new starter link resend revoke',
    steps: [
      'Go to People and add the employee (or open an existing employee record).',
      'On the employee record, choose “Email Invite Link”.',
      'The employee receives an email with a secure link that works once and expires after 72 hours.',
      'They open the link, choose their own password, and are signed in to their My space.',
      'Need to send it again? Use “Email Invite Link” again — the old link stops working. “Revoke Links” cancels any outstanding link.',
    ],
    tips: [
      'If email is not set up yet, the app shows you a prepared email you can copy and send yourself.',
      'Never share passwords by email or chat — the invite link is the safe way.',
      'Check the employee’s email address is correct before sending; a typo is the most common reason invites “never arrive”.',
    ],
    link: { to: '/people', label: 'Open People' },
  }),
  g({
    slug: 'import-history-data',
    title: 'Import past employees and history from a spreadsheet (CSV)',
    category: 'People & hiring',
    summary: 'Bring in employees from previous years in bulk, with a dry-run check before anything is saved.',
    roles: ['owner', 'admin'],
    keywords: 'import csv bulk historical past years spreadsheet upload dry run template',
    steps: [
      'Go to Import history data (Owner/Admin only) and download the template, or load the sample data to see the format.',
      'Fill in one row per employee. UK dates (DD/MM/YYYY) and ISO dates both work. Past joiners and leavers are fine — backdate start and end dates as far as you need.',
      'Upload or paste the CSV and run the dry-run preview. Nothing is saved yet.',
      'Read the row-by-row report: errors (missing fields, bad dates, duplicates) and warnings are listed so you can fix the file.',
      'When the preview looks right, commit the import. Valid rows are added together, manager links are resolved, and an import report is kept for audit.',
      'Optionally create login accounts for active staff — they activate with the secure invite link, never a shared password.',
    ],
    tips: [
      'Import managers in the same file and reference them by manager_email; the links are connected automatically.',
      'Tick “stop on any error” if you want an all-or-nothing import.',
      'Documents for past years can be uploaded afterwards and backdated into the right year folder.',
    ],
    link: { to: '/import', label: 'Open Import history data' },
  }),
  g({
    slug: 'hiring-pipeline',
    title: 'Hiring: job openings, candidates and interviews',
    category: 'People & hiring',
    summary: 'Track candidates from Applied to Hired, schedule interviews and collect feedback.',
    roles: ['owner', 'admin', 'manager'],
    keywords: 'hiring recruitment candidates pipeline interview job opening vacancy rating feedback',
    steps: [
      'Open Hiring & onboarding and create a job opening: title, department, location, type, number of positions and salary range in GBP.',
      'Add candidates to the opening. Each candidate card moves through Applied → Screening → Interview → Offer → Hired (or Rejected/Withdrawn).',
      'Open a candidate to add a 1–5 rating, summary/CV highlights, notice period and right-to-work notes.',
      'Schedule an interview (video, phone, in person or assessment) with date, duration, location/link and interviewers. You can email the invitation to the candidate.',
      'After the interview, record feedback and a rating. Stage changes and feedback are logged on the candidate automatically.',
      'Use the Upcoming Interviews tab to see everything booked in the next days.',
    ],
    tips: [
      'Managers only see openings and candidates for their own department.',
      'Scheduling an interview automatically moves early-stage candidates to the Interview stage.',
    ],
    link: { to: '/hiring', label: 'Open Hiring' },
  }),
  g({
    slug: 'convert-candidate-offer-letter',
    title: 'Hire a candidate: convert to employee and offer letter',
    category: 'People & hiring',
    summary: 'One click turns a successful candidate into an employee with invite email, offer letter and onboarding.',
    roles: ['owner', 'admin'],
    keywords: 'convert hire offer letter pdf onboarding probation start date new employee',
    steps: [
      'Open the candidate in Hiring and choose “Convert to employee” (Admin/Owner only).',
      'Confirm the job details: title, department, start date, salary and probation length.',
      'The app creates the employee record and login account, and emails the secure set-password invite link.',
      'If you choose it, a branded offer-letter PDF is generated (GBP salary, UK dates, probation/notice/leave and right-to-work wording) and filed in the employee’s documents.',
      'An onboarding checklist starts automatically and the probation end date is set from the probation length.',
    ],
    tips: [
      'A candidate can only be converted once — the button is blocked after conversion to prevent duplicates.',
      'You can also generate an offer letter later from the employee record.',
    ],
    link: { to: '/hiring', label: 'Open Hiring' },
  }),
  g({
    slug: 'employee-records-timeline',
    title: 'Employee records and the timeline',
    category: 'People & hiring',
    summary: 'One record per person: job, contact, right-to-work, documents, leave, payslips and a full history timeline.',
    roles: ['owner', 'admin', 'manager'],
    keywords: 'employee record profile timeline history tabs details ni passport visa right to work',
    steps: [
      'Go to People and open an employee. The record is organised into tabs: overview, job, personal details, right-to-work, attendance, leave, documents, payslips, tasks and more.',
      'The Timeline tab shows the whole story in date order: hired, onboarding steps, leave, documents, acceptances, payslips, tasks and probation end.',
      'Use the search bar at the top to jump to any employee by name or code.',
      'Sensitive fields (NI number, share code, passport number, payslips) are only visible to admins/owner — managers do not see them.',
    ],
    tips: [
      'Keep visa and passport expiry dates filled in on the right-to-work tab — they drive the dashboard expiry warnings and reminders.',
      'Everything is scoped to your company: you can never open another company’s employee, even with a direct link.',
    ],
    link: { to: '/people', label: 'Open People' },
  }),

  // ---------------------------------------------------------- Time & leave
  g({
    slug: 'attendance-clock-in',
    title: 'Attendance: clock in, breaks and corrections',
    category: 'Time & leave',
    summary: 'Employees clock in/out and record breaks; managers review the day and fix mistakes.',
    roles: ['all'],
    keywords: 'attendance clock in out break late absent correction times',
    steps: [
      'Employees: open My attendance (or the dashboard) and tap Clock in when you start, Break when you pause, and Clock out when you finish.',
      'Managers/admins: open Attendance to see who is in, who is late, who is absent and who forgot to clock out.',
      'If a time is wrong, the employee can request an attendance correction with a reason; it appears in the Approvals Centre for a manager to approve.',
      'Late arrivals and early departures are calculated against the rota automatically.',
    ],
    tips: [
      'Forgot to clock out? The record shows as a missing clock-out on the dashboard until it is corrected.',
      'Attendance uses the company timezone (Europe/London by default), so times stay correct across BST changes.',
    ],
    link: { to: '/my/attendance', label: 'My attendance' },
  }),
  g({
    slug: 'rota-shifts',
    title: 'Calendar & rota: shifts and shift swaps',
    category: 'Time & leave',
    summary: 'Plan who works when, publish the rota, and let staff request swaps.',
    roles: ['owner', 'admin', 'manager', 'employee'],
    keywords: 'rota shifts schedule calendar swap publish working pattern',
    steps: [
      'Managers/admins: open Calendar & rota to create shift types and assign shifts to people and departments.',
      'UK bank holidays (England & Wales, including substitute days) are already on the calendar and can be edited.',
      'Employees see their own shifts under My rota.',
      'If an employee cannot work a shift, they can request a swap; the request goes to the Approvals Centre.',
    ],
    tips: [
      'Scotland and Northern Ireland bank holidays differ — edit the holiday list in the calendar if your team is based there.',
      'The dashboard “Scheduled today” number comes from the rota, so keep it up to date for accurate absence figures.',
    ],
    link: { to: '/calendar', label: 'Open Calendar & rota' },
  }),
  g({
    slug: 'timesheets',
    title: 'Timesheets: import, check and confirm hours',
    category: 'Time & leave',
    summary: 'Upload timesheet files, validate every row, then confirm — errors are reported, never silently dropped.',
    roles: ['owner', 'admin', 'manager'],
    keywords: 'timesheets hours import upload xlsx csv validate confirm payroll hours',
    steps: [
      'Open Timesheets and upload the timesheet file (Excel or CSV).',
      'Run validate. Every row is checked and problems are listed row by row — fix the file or the data and validate again.',
      'Preview the totals, then confirm to save the timesheet.',
      'Confirmed hours feed reports and can be exported for your payroll provider.',
    ],
    tips: [
      'This product does not calculate pay or tax. You upload finished payslips for employees to view (see the Payslips guide).',
      'Validation is fast even for large files; if a row fails, the rest still report normally.',
    ],
    link: { to: '/timesheets', label: 'Open Timesheets' },
  }),
  g({
    slug: 'leave-requests',
    title: 'Leave & holidays: request, approve and balances',
    category: 'Time & leave',
    summary: 'Employees request time off; managers approve from one place; balances update automatically.',
    roles: ['all'],
    keywords: 'leave holiday annual sick request approve balance allowance time off',
    steps: [
      'Employees: open My leave, choose the leave type and dates, add a note if needed, and submit. Your remaining balance is shown before you send it.',
      'Managers/admins: requests appear in the Approvals Centre and under Leave & holidays. Approve or reject there — the employee is notified either way.',
      'Approved leave shows on the calendar and the dashboard “On leave today” count, and is excluded from absence figures.',
      'Bank holidays are separate from annual leave allowance unless your contracts say otherwise — check your leave-type settings.',
    ],
    tips: [
      'UK statutory holiday is 28 days including bank holidays for full-time staff; the default here is 20 days plus bank holidays, which you can change per company/contract.',
      'Rejecting with a short reason saves follow-up questions — the employee sees it in their notification.',
    ],
    link: { to: '/my/leave', label: 'My leave' },
  }),
  g({
    slug: 'tasks',
    title: 'Tasks: assign work and track it',
    category: 'Time & leave',
    summary: 'Create tasks for people or teams, set due dates, and see what is overdue.',
    roles: ['all'],
    keywords: 'tasks assign todo work due date overdue bulk',
    steps: [
      'Managers/admins: open Tasks and create a task with a title, description, due date and assignees. Bulk assignment is available for whole teams.',
      'Employees see their tasks under My tasks and update the status as they work.',
      'Overdue tasks are highlighted on the dashboard and in the Approvals Centre so nothing slips.',
    ],
    tips: [
      'Use tasks for onboarding steps, document chases and one-off jobs — anything with an owner and a date.',
    ],
    link: { to: '/tasks', label: 'Open Tasks' },
  }),

  // ---------------------------------------------------------- Documents & pay
  g({
    slug: 'documents-folders',
    title: 'Documents: year folders, backdating and verification',
    category: 'Documents & pay',
    summary: 'Files are organised Employee → Year → Type, including documents from previous years.',
    roles: ['all'],
    keywords: 'documents folders year upload backdate historical files verification right to work contract',
    steps: [
      'Managers/admins: open Documents to browse by employee, then year, then document type — like a file manager. Search and year filters work across everything.',
      'Upload a document and set its document date. Backdate it (last year, three years ago — any date) and it files itself into that year’s folder.',
      'Employees upload and view their own files under My documents, with the same search and year filter.',
      'Documents that need checking (for example right-to-work evidence) go through verification: submitted → approved, or sent back with a reason.',
      'Files are stored privately and are only streamed to signed-in users who are allowed to see them — links cannot be shared publicly.',
    ],
    tips: [
      'Use consistent types (Contract, Right to Work, Payslip, ID) so folders stay tidy and searchable.',
      'Set an expiry date on documents that expire — they join the expiry reminders automatically.',
    ],
    link: { to: '/documents', label: 'Open Documents' },
  }),
  g({
    slug: 'document-acceptance',
    title: 'Read & accept: employees sign off documents by typing their name',
    category: 'Documents & pay',
    summary: 'Offer letters and policies can be accepted in the app, with a full audit record.',
    roles: ['employee', 'owner', 'admin'],
    keywords: 'accept sign signature read accept offer letter policy typed name',
    steps: [
      'Employees: open My documents and choose “Read & Accept” on the document.',
      'Read it, type your full name exactly as it appears on your record, and confirm.',
      'The acceptance is stored with the date/time and shown as “Accepted” on the document and on your timeline. Admins are notified.',
      'If the document is replaced with a new version, you will be asked to accept the new version.',
    ],
    tips: [
      'This is an auditable acceptance record, not a qualified electronic signature. For contracts that legally need a formal e-signature service, use one alongside this.',
      'The name must match your employee record exactly — check spelling if it is rejected.',
    ],
    link: { to: '/my/documents', label: 'My documents' },
  }),
  g({
    slug: 'payslips',
    title: 'Payslips: upload for employees to view and download',
    category: 'Documents & pay',
    summary: 'Admin uploads the finished payslip; the employee sees it privately in My payslips.',
    roles: ['owner', 'admin', 'employee'],
    keywords: 'payslips pay salary upload publish download monthly',
    steps: [
      'Admins: open Payslips, choose the employee and pay month/year, upload the payslip file and publish it.',
      'The employee is notified and can view or download it under My payslips, organised by year.',
      'Only the employee and admins/owner can see a payslip — managers cannot.',
    ],
    tips: [
      'Payroll calculation and HMRC filing are deliberately not part of this product: run payroll as you do today, then upload the payslips here.',
      'Uploading for a past month is fine — set the correct pay month/year and it files into the right year.',
    ],
    link: { to: '/payslips', label: 'Open Payslips' },
  }),

  // ---------------------------------------------------------- Approvals & compliance
  g({
    slug: 'approvals-centre',
    title: 'Approvals Centre: everything waiting on you, in one place',
    category: 'Approvals & compliance',
    summary: 'Leave, documents, attendance corrections, shift swaps, support, overdue tasks and expiries — approve inline.',
    roles: ['owner', 'admin', 'manager'],
    keywords: 'approvals centre pending approve reject leave documents swaps support overdue',
    steps: [
      'Open Approvals from the sidebar. Each section shows what is waiting: leave requests, document verification, attendance corrections, shift swaps, support tickets, overdue tasks, onboarding, probation ending soon and interviews this week.',
      'Approve or reject inline without opening each record. Rejections ask for a reason (required for documents) and the employee is notified.',
      'Right-to-work, visa and passport expiries within 90 days are listed here too, so compliance checks are never buried.',
      'Managers only see items for their own department.',
    ],
    tips: [
      'Make the Approvals Centre your first stop each morning — the dashboard “Needs attention” number is the same queue.',
    ],
    link: { to: '/approvals', label: 'Open Approvals' },
  }),
  g({
    slug: 'visa-expiry-reminders',
    title: 'Visa, passport and probation expiry dates — never miss one',
    category: 'Approvals & compliance',
    summary: 'Expiry dates are colour-coded on the dashboard and Approvals Centre, with automatic daily reminder emails.',
    roles: ['owner', 'admin', 'manager', 'employee'],
    keywords: 'visa expiry passport probation right to work reminder overdue 90 days 30 days compliance',
    steps: [
      'Keep visa expiry, passport expiry and probation end dates filled in on each employee record (right-to-work tab).',
      'The admin dashboard shows an “Expiries needing attention” card: red for overdue or within 30 days, amber for within 90 days. Click a name to open that employee.',
      'The same list appears in the Approvals Centre under “Right-to-work / visa / passport expiries”.',
      'Reminders now run automatically every day (7:00am UK time by default): employees are emailed, and their manager and admins get an in-app notification. Candidate interviews in the next 48 hours are included. Each reminder is sent once per window (90, 30 and 7 days, and overdue), so nobody gets spammed.',
      'The Approvals Centre shows when reminders last ran and when they run next, with a “Run now” button if you do not want to wait. Owners/admins can turn daily reminders off, or change how far ahead they start (90/60/30/7 days), in Settings.',
      'Employees can see their own visa/passport/probation dates in My space, with the same colour warnings.',
    ],
    tips: [
      'A visa expiry means a right-to-work re-check is needed before that date — book it early; the 90-day warning exists for this.',
      'If the server was off at the scheduled time, reminders catch up automatically when it starts again — a day is never skipped or sent twice.',
    ],
    link: { to: '/approvals', label: 'Check expiries in Approvals' },
  }),
  g({
    slug: 'notifications-support',
    title: 'Notifications, announcements and asking for help',
    category: 'Approvals & compliance',
    summary: 'Stay in the loop: in-app notifications, company announcements and support tickets.',
    roles: ['all'],
    keywords: 'notifications announcements support tickets help messages bell unread',
    steps: [
      'The bell at the top shows unread notifications: approvals, invites, reminders, payslips and announcements.',
      'Open Notifications to read everything in one list.',
      'Employees: use “Message your company admin” (My support) to raise a ticket — for example a wrong payslip or a broken login.',
      'Admins/managers: tickets land in the Support inbox and the Approvals Centre; reply and close them there.',
      'Admins can publish announcements to everyone, a department, or selected employees.',
    ],
    tips: [
      'If an email invite has not arrived, check spam first, then resend from the employee record.',
    ],
    link: { to: '/notifications', label: 'Open Notifications' },
  }),
  g({
    slug: 'reports-audit',
    title: 'Reports, audit log and login activity',
    category: 'Approvals & compliance',
    summary: 'Headcount and activity reports, plus a full record of who did what and who signed in.',
    roles: ['owner', 'admin', 'manager'],
    keywords: 'reports export audit log login activity security history gdpr',
    steps: [
      'Open Reports for workforce numbers and exports you can share or file.',
      'The Audit log records important actions (who, what, when). Sensitive values such as passwords and ID numbers are redacted automatically.',
      'Login activity shows sign-ins, failures and locked accounts; repeated failures are flagged on the dashboard.',
      'Verification shows documents waiting for a right-to-work or ID check.',
    ],
    tips: [
      'Review login activity if an account looks compromised, then reset that user’s password from their record.',
    ],
    link: { to: '/reports', label: 'Open Reports' },
  }),

  // ---------------------------------------------------------- Company & billing
  g({
    slug: 'roles-permissions',
    title: 'Roles & permissions: who can see and do what',
    category: 'Company & billing',
    summary: 'Owner, Admin, Manager and Employee — each role sees exactly what it should, nothing more.',
    roles: ['all'],
    keywords: 'roles permissions owner admin manager employee access who sees what security',
    steps: [
      'Owner: everything, plus billing, plan changes, data export and company deactivation. The person who created the company is the Owner.',
      'Admin: full people management — employees, hiring, import, settings, documents, payslips, reports. Cannot change billing.',
      'Manager: their own department only — team attendance, leave and approvals. Managers never see NI numbers, passport numbers, admin notes or payslips.',
      'Employee: only their own My space — attendance, rota, tasks, leave, documents, payslips and profile.',
      'Every company’s data is isolated: nobody can see another company’s people or files, even by guessing a link.',
    ],
    tips: [
      'Give people the lowest role that lets them do their job; you can change roles later from the employee record.',
    ],
  }),
  g({
    slug: 'settings-centre',
    title: 'Settings Centre: turn features on or off, dark mode',
    category: 'Company & billing',
    summary: 'Owners and admins can switch whole features off for the company; everyone can choose light, dark or system theme.',
    roles: ['all'],
    keywords: 'settings centre turn off disable feature toggle dark mode light theme appearance notifications',
    steps: [
      'Owners and admins: open Settings Centre from the Company menu.',
      'Use the switches under “Features on / off” — hiring, attendance, rota, timesheets, leave, tasks, documents, payslips, support, announcements, reports, guided tour and Help Centre.',
      'A turned-off feature disappears from everyone’s menus, and its pages show a friendly “turned off” message. Nothing is deleted; switch it back on any time and everything is still there.',
      'Dashboard, People, My space, billing, settings and account security always stay on.',
      'The same page controls automatic daily reminders and requiring two-factor authentication for owners and admins.',
      'Everyone: choose Light, Dark or System appearance from the moon/sun button at the top, or under My space → My settings. System follows your device. Your choice is saved to your account.',
      'My settings also lets you turn in-app and email notifications on or off. Important security emails are always sent.',
    ],
    tips: [
      'Turn off features your company does not use so menus stay simple for employees.',
      'Dark mode is easier on the eyes at night and on OLED phone screens.',
    ],
    link: { to: '/settings', label: 'Open Settings Centre' },
  }),
  g({
    slug: 'billing-plans-trial',
    title: 'Billing: trial, plans, seats and Stripe payments',
    category: 'Company & billing',
    summary: '14-day free trial, then per-employee pricing. Card payments, invoices and cancellation via Stripe.',
    roles: ['owner', 'admin'],
    keywords: 'billing plans pricing trial stripe payment card invoice cancel upgrade seats subscription',
    steps: [
      'Open Company & billing (Owner/Admin can view; only the Owner can change the plan).',
      'Plans are per employee per month: Starter £3.99 (up to 25 employees), Growth £6.99 (up to 100), Business £10.99 (unlimited), billed annually; monthly billing is 20% more.',
      'Your 14-day trial runs on Growth with no card. Choose a plan before it ends to keep adding employees.',
      'Paying opens Stripe Checkout: enter card details there (never in this app). Any remaining trial days carry over.',
      'Use the billing portal to update your card, download invoices, or cancel. If a payment fails, you get a grace period and warnings before anything is restricted.',
      'Seat limits are enforced when adding, importing or converting employees. If you hit the limit, upgrade the plan or archive leavers.',
    ],
    tips: [
      'Until live Stripe keys are set in the server settings, billing runs in a clearly labelled demo mode so you can test the whole flow safely.',
      'Cancelling never deletes your data or locks people out of existing records; it only stops adding new employees after the period ends.',
    ],
    link: { to: '/billing', label: 'Open Company & billing' },
  }),
  g({
    slug: 'data-export-company',
    title: 'Export your data and manage the company',
    category: 'Company & billing',
    summary: 'Download a JSON export of your company data, or deactivate the company safely.',
    roles: ['owner'],
    keywords: 'export data download gdpr delete deactivate close company backup',
    steps: [
      'Open Company & billing and choose the data export to download your company’s records as JSON (metadata only — no passwords, tokens or file contents).',
      'To close the workspace, the Owner can deactivate the company by typing the company name to confirm. Sign-ins are then rejected.',
      'Deactivation is reversible by support; data is not hard-deleted automatically.',
    ],
    tips: [
      'Export before making big changes (bulk imports, plan changes) so you always have a snapshot.',
    ],
    link: { to: '/billing', label: 'Open Company & billing' },
  }),

  // ---------------------------------------------------------- My space
  g({
    slug: 'my-space-overview',
    title: 'My space: your own records in one place',
    category: 'My space',
    summary: 'Attendance, rota, tasks, leave, documents, payslips and your profile — only yours, nobody else’s.',
    roles: ['employee', 'all'],
    keywords: 'my space profile overview self service employee home',
    steps: [
      'After signing in, your dashboard and the “My space” sidebar section show your own information only.',
      'My overview: today’s shift, clock-in state, upcoming shifts, pending tasks, recent payslips and announcements.',
      'My profile: check your contact details and keep them up to date; tell HR if job details look wrong.',
      'Your visa, passport and probation dates (if recorded) are shown with colour warnings as they approach.',
    ],
    tips: [
      'Admins and managers have a My space too — no switching accounts to see your own payslip.',
    ],
    link: { to: '/my', label: 'Open My space' },
  }),
  g({
    slug: 'my-leave-payslips-documents',
    title: 'My leave, payslips and documents',
    category: 'My space',
    summary: 'Book time off, download payslips and find your files by year.',
    roles: ['employee'],
    keywords: 'my leave holiday payslip documents download year folder accept',
    steps: [
      'My leave: see your balance, request dates, and track whether each request is pending, approved or rejected.',
      'My payslips: view and download payslips by month and year. Only you and admins can see them.',
      'My documents: search or filter by year to find contracts, letters and ID documents. Upload new documents when HR asks.',
      'If a document says “Read & Accept”, open it, read it, and type your full name to accept.',
    ],
    tips: [
      'Payslip missing? Raise it via “Message your company admin” so it is tracked as a support ticket.',
    ],
    link: { to: '/my/leave', label: 'My leave' },
  }),

  // ---------------------------------------------------------- Account & security
  g({
    slug: 'password-account',
    title: 'Your account: password, sign-in help and security',
    category: 'Account & security',
    summary: 'Set or reset your password safely and keep your account secure.',
    roles: ['all'],
    keywords: 'password forgot reset change login sign in locked security account two-factor 2fa authenticator backup codes',
    steps: [
      'First sign-in: use the invite link from your email and choose your own password (at least 8 characters). The link works once and expires after 72 hours.',
      'Forgot your password? Choose “Forgot password” on the sign-in page. A reset link is emailed and expires after 1 hour. For security, the page never confirms whether an email exists.',
      'Change your password anytime from your name (top right) → Change password. Other signed-in sessions are ended automatically.',
      'Too many failed attempts lock the account for a short time. Wait, then try again or use the reset link.',
      'Turn on two-factor authentication (2FA) under My space → Account security. You will need an authenticator app such as Google Authenticator or Microsoft Authenticator: enter your password, add the setup key to the app (Add account → Enter a setup key, time-based), then confirm with the 6-digit code it shows.',
      'After turning 2FA on you get 8 backup codes, shown once. Save them in a password manager — each one signs you in once if you lose your phone.',
      'With 2FA on, signing in asks for your password first, then the 6-digit code from your app (or a backup code).',
      'To turn 2FA off or make new backup codes, go to Account security and enter your password plus a current code. Owners/admins cannot turn it off while the company requires it (Settings → Require two-factor authentication for owners & admins).',
    ],
    tips: [
      'Nobody from the company will ever ask for your password. Admins can send you a fresh invite/reset link instead.',
      'Use a unique password you do not use elsewhere.',
      'Nobody will ever ask for your authenticator or backup codes. If someone does, it is a scam — do not share them.',
      'Lost your phone and your backup codes? Your company owner/admin can help you regain access.',
    ],
    link: { to: '/forgot-password', label: 'Reset password' },
  }),
  g({
    slug: 'guided-tour-help',
    title: 'Take the guided tour and get more help',
    category: 'Account & security',
    summary: 'A one-minute tour of the workspace, replayable anytime, plus where to get help.',
    roles: ['all'],
    keywords: 'tour guided walkthrough help support learn training onboarding',
    steps: [
      'The guided tour runs automatically the first time you sign in. Use Next/Back to move, or Skip to finish early. Arrow keys work too.',
      'Replay it anytime from your name (top right) → “Take the tour”, or from the Help Centre home page.',
      'Search this Help Centre for any feature — guides are written in plain steps with tips.',
      'Still stuck? Employees can use “Message your company admin”; admins can check the Support inbox.',
    ],
    tips: [
      'The tour adapts to your role: employees see My space highlights; owners also see billing.',
    ],
    link: { to: '/help', label: 'Help Centre home' },
  }),
  g({
    slug: 'contact-support',
    title: 'Contact Teamware support',
    category: 'Account & security',
    summary: 'Two levels: employees message their company admin; owners/admins contact the Teamware team and can escalate app issues.',
    roles: ['all'],
    keywords: 'support contact help ticket bug billing problem broken error message teamware',
    steps: [
      'Employees and managers: choose “Message your company admin” — your ticket goes to your own company owner/admin, not to Teamware.',
      'Owners and admins: choose “Contact Teamware support” in the left menu (under Help), then “New support ticket”.',
      'Give a short subject, pick a category and priority, and describe what you were doing, what you expected, and what happened instead.',
      'Attach a screenshot if you can (image, PDF or text file, up to 5 MB) — it helps us fix things faster.',
      'We automatically include your company, name, role, the page you are on and your browser, so you do not need to type those.',
      'Replies appear in the same ticket and we email you. Ticket statuses: Open, In progress, Waiting on you, Resolved, Closed.',
      'Replying to a resolved or closed ticket reopens it automatically.',
      'Owners/admins: if an employee ticket in your Support inbox is really a Teamware app issue, use “Escalate to Teamware support” on that ticket — the conversation (not your internal notes) is shared with us and linked both ways.',
    ],
    tips: [
      'Employee problems (leave, payslips, documents) go to your company admin. Only owners/admins can contact Teamware support directly.',
      'Never send passwords or other secrets in a support ticket — we will never ask for them.',
      'Everyone in your company can see your company\u2019s support tickets, so keep personal details out.',
    ],
    link: { to: '/contact-support', label: 'Contact support' },
  }),
];

/** Instant search across title, summary, keywords, steps and tips. */
export function searchGuides(query: string, guides: HelpGuide[] = HELP_GUIDES): HelpGuide[] {
  const q = query.trim().toLowerCase();
  if (!q) return guides;
  const terms = q.split(/\s+/).filter(Boolean);
  const scored = guides
    .map((guide) => {
      const title = guide.title.toLowerCase();
      const haystack = [guide.title, guide.summary, guide.keywords, guide.category, ...guide.steps, ...guide.tips]
        .join(' ')
        .toLowerCase();
      if (!terms.every((t) => haystack.includes(t))) return null;
      let score = 0;
      for (const t of terms) {
        if (title.includes(t)) score += 5;
        if (guide.keywords.toLowerCase().includes(t)) score += 3;
        if (guide.summary.toLowerCase().includes(t)) score += 2;
      }
      return { guide, score };
    })
    .filter((x): x is { guide: HelpGuide; score: number } => x !== null)
    .sort((a, b) => b.score - a.score);
  return scored.map((x) => x.guide);
}

/** Guides most relevant to a role, in a sensible reading order. */
export function guidesForRole(role: string | null | undefined, guides: HelpGuide[] = HELP_GUIDES): HelpGuide[] {
  if (!role) return guides;
  const mine = guides.filter((x) => x.roles.includes('all') || x.roles.includes(role as HelpRole));
  const rest = guides.filter((x) => !mine.includes(x));
  return [...mine, ...rest];
}

export function guideBySlug(slug: string): HelpGuide | undefined {
  return HELP_GUIDES.find((x) => x.slug === slug);
}
