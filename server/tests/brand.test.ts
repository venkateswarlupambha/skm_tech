import { describe, it, expect } from 'vitest';
import { PRODUCT_NAME, PRODUCT_TAGLINE, EMAIL_FOOTER } from '../src/config/brand.js';
import { sendEmail, buildEmailHtml } from '../src/services/mailService.js';
import { AppConfig } from '../src/config/env.js';

describe('Teamware product brand', () => {
  it('uses the Teamware name and tagline', () => {
    expect(PRODUCT_NAME).toBe('Teamware');
    expect(PRODUCT_TAGLINE).toBe('People management, made simple');
  });

  it('adds the Teamware footer to prepared emails exactly once', async () => {
    const config = { smtpHost: '', mailFrom: '' } as AppConfig;
    const result = await sendEmail(config, {
      to: 'a@example.co.uk',
      subject: 'Invite',
      text: 'Hello,\n\nSet your password.',
    });
    expect(result.prepared?.text).toContain(EMAIL_FOOTER);
    expect(result.prepared?.text.split(EMAIL_FOOTER)).toHaveLength(2);
  });

  it('builds an HTML email with the Teamware logo header and escaped body', () => {
    const config = { appPublicUrl: 'https://app.example.co.uk', appOrigin: '' } as AppConfig;
    const html = buildEmailHtml(config, 'Hello <b>there</b>\nOpen https://app.example.co.uk/set-password?token=abc');
    expect(html).toContain('https://app.example.co.uk/logo.svg');
    expect(html).toContain('Team<span');
    expect(html).toContain('&lt;b&gt;there&lt;/b&gt;');
    expect(html).toContain('<a href="https://app.example.co.uk/set-password?token=abc"');
  });
});
