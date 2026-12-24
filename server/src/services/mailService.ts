import nodemailer from 'nodemailer';
import { AppConfig } from '../config/env.js';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
}

export interface MailResult {
  sent: boolean;
  /** Why the email was not sent automatically (when sent === false). */
  reason?: string;
  /**
   * The fully prepared email, returned to the admin so they can copy/send it
   * manually when no SMTP server is configured. Contains whatever the caller
   * put in the body (e.g. a temporary password) — admin-only endpoints only.
   */
  prepared?: OutgoingEmail;
}

export function isMailConfigured(config: AppConfig): boolean {
  return Boolean(config.smtpHost && config.mailFrom);
}

/**
 * Send an email via SMTP when configured (SMTP_HOST, SMTP_PORT, SMTP_SECURE,
 * SMTP_USER, SMTP_PASS, MAIL_FROM). When SMTP is not configured, returns the
 * prepared email instead of failing, so flows like "send login details" still
 * work end-to-end with a copy-and-send fallback.
 */
export async function sendEmail(config: AppConfig, email: OutgoingEmail): Promise<MailResult> {
  if (!isMailConfigured(config)) {
    return {
      sent: false,
      reason: 'SMTP is not configured on the server (set SMTP_HOST and MAIL_FROM in .env).',
      prepared: email,
    };
  }
  try {
    const transport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort || 587,
      secure: Boolean(config.smtpSecure),
      auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass || '' } : undefined,
    });
    await transport.sendMail({
      from: config.mailFrom,
      to: email.to,
      subject: email.subject,
      text: email.text,
    });
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message : 'SMTP send failed',
      prepared: email,
    };
  }
}
