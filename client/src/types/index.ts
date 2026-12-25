export interface CompanyInfo {
  id: number;
  name: string;
  slug?: string;
  plan?: string;
  status?: string;
  employeeLimit?: number | null;
  employeeCount?: number;
}

export interface AuthUser {
  userId: number;
  username: string;
  email: string;
  companyId?: number;
  company?: CompanyInfo;
  roleName: 'owner' | 'admin' | 'manager' | 'employee' | string;
  roleDisplayName: string;
  employeeId: number | null;
  employeeCode: string | null;
  fullName: string;
  departmentId: number | null;
  mustChangePassword: boolean;
  twoFactorEnabled?: boolean;
  twoFactorSetupRequired?: boolean;
  tourCompletedAt?: string | null;
  lastLoginAt?: string | null;
  lastLogoutAt?: string | null;
  permissions: string[];
  unreadNotifications?: number;
  themePreference?: 'light' | 'dark' | 'system';
  notifyEmail?: boolean;
  notifyInApp?: boolean;
}

export interface PublicSettings {
  companyName: string;
  hasLogo: boolean;
  brandColor?: string;
  companyEmail?: string;
  companyPhone?: string;
  companyWebsite?: string;
  country?: string;
  currency?: string;
  timezone: string;
  dateFormat: string;
  timeFormat: string;
  weekStartDay: string;
  calendarMinYear: number;
  calendarMaxYear: number;
  features?: Record<string, boolean>;
}

export interface Department {
  id: number;
  name: string;
  code: string;
  description: string;
  employee_count?: number;
}

export interface EmployeeRow {
  id: number;
  user_id: number | null;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  address: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  emergency_contact_relation: string;
  ni_number?: string;
  share_code?: string;
  passport_number?: string;
  passport_expiry_date?: string | null;
  right_to_work_status?: string;
  visa_type?: string;
  visa_expiry_date?: string | null;
  department_id: number | null;
  department_name?: string | null;
  job_title: string;
  manager_employee_id: number | null;
  manager_name?: string | null;
  employment_type: string;
  employment_status: string;
  start_date: string;
  end_date: string | null;
  probation_end_date?: string | null;
  onboarding_status: string;
  verification_status: string;
  admin_notes?: string;
  username?: string | null;
  account_status?: string | null;
  role_name?: string | null;
  role_display_name?: string | null;
  onboarding_done?: number;
  onboarding_total?: number;
  profile_photo_path?: string | null;
}

export interface ShiftType {
  id: number;
  name: string;
  start_time: string;
  end_time: string;
  break_minutes: number;
  color: string;
  description: string;
  is_default: number;
}
