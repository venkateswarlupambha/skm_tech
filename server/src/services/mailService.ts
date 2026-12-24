import nodemailer from 'nodemailer';
import { AppConfig } from '../config/env.js';
import { EMAIL_FOOTER, PRODUCT_NAME, PRODUCT_TAGLINE } from '../config/brand.js';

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


function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** HTML version with the Teamware logo header; text version is always sent too. */
export function buildEmailHtml(config: AppConfig, text: string): string {
  const base = (config.appPublicUrl || config.appOrigin || '').replace(/\/$/, '');
  const body = escapeHtml(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#4f46e5">$1</a>')
    .replace(/\n/g, '<br>');
  return [
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">',
    `<div style="display:flex;align-items:center;gap:10px;margin-bottom:20px">`,
    base ? `<img src="${base}/logo.svg" width="36" height="36" alt="${PRODUCT_NAME}" style="border-radius:9px">` : '',
    `<span style="font-size:19px;font-weight:800;letter-spacing:-0.5px">Team<span style="color:#4f46e5">ware</span></span>`,
    `<span style="color:#64748b;font-size:13px">${PRODUCT_TAGLINE}</span></div>`,
    `<div style="font-size:15px;line-height:1.6">${body}</div>`,
    '</div>',
  ].join('');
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
export async function sendEmail(config: AppConfig, rawEmail: OutgoingEmail): Promise<MailResult> {
  // Every product email (invite, reset, interview, reminder) carries the
  // Teamware footer; the customer company's own name stays in the body.
  const email: OutgoingEmail = rawEmail.text.includes(EMAIL_FOOTER)
    ? rawEmail
    : { ...rawEmail, text: `${rawEmail.text.trimEnd()}\n\n—\n${EMAIL_FOOTER}` };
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
      html: buildEmailHtml(config, email.text),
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
