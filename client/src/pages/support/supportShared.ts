export interface SupportTicket {
  id: number;
  ticketNumber: string;
  companyId: number;
  companyName?: string;
  createdByName?: string;
  createdByEmail?: string;
  category: string;
  subject: string;
  priority: string;
  status: string;
  pageUrl: string;
  browser: string;
  appVersion: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  messageCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportMessage {
  id: number;
  ticketId: number;
  senderName?: string;
  senderKind: string;
  message: string;
  isInternalNote: boolean;
  attachmentName: string | null;
  hasAttachment: boolean;
  createdAt: string;
}

export const STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_on_customer: 'Waiting on you',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const CATEGORY_LABELS: Record<string, string> = {
  general: 'General question',
  billing: 'Billing & plans',
  bug: 'Something is broken',
  how_to: 'How do I…?',
  account: 'Account & login',
  feature_request: 'Feature request',
  other: 'Other',
};

export const PRIORITY_LABELS: Record<string, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};
