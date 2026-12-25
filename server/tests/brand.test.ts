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

describe('Landing demo player', () => {
  it('ships the animated demo section with all six scenes and no video file', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = path.resolve(process.cwd());
    const landing = fs.readFileSync(path.join(root, 'client/src/pages/LandingPage.tsx'), 'utf8');
    const player = fs.readFileSync(path.join(root, 'client/src/components/DemoPlayer.tsx'), 'utf8');
    expect(landing).toContain('See Teamware in action');
    expect(landing).toContain('Watch the 20-second demo');
    expect(landing).toContain('href="#demo"');
    for (const title of [
      'Your whole company at a glance',
      'Hiring, without the spreadsheets',
      'Approvals in one inbox',
      'Documents filed by year',
      'Every employee gets My space',
      'Support that goes to the right place',
    ]) {
      expect(player).toContain(title);
    }
    // No binary video: the demo is animated in-browser.
    expect(player).not.toMatch(/\.mp4|<video/);
    expect(player).toContain('prefers-reduced-motion');
  });
});

describe('Landing trust redesign', () => {
  it('builds trust from real facts only — no fake social proof', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = path.resolve(process.cwd());
    const landing = fs.readFileSync(path.join(root, 'client/src/pages/LandingPage.tsx'), 'utf8');
    for (const text of [
      'Built for UK companies',
      'Visa & passport expiry alerts',
      'row-level security',
      'Two-factor authentication',
      'Questions, answered honestly',
      'does not calculate payroll',
      'No card required',
      'Cancel any time',
    ]) {
      expect(landing).toContain(text);
    }
    // No invented testimonials, ratings, counts or certifications.
    expect(landing).not.toMatch(/testimonial|5-star|five-star|trusted by \d|join \d|ISO 27001|SOC 2/i);
  });
});

describe('Responsive layout guards', () => {
  it('keeps pages flexible with no sideways scroll on small screens', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = path.resolve(process.cwd());
    const css = fs.readFileSync(path.join(root, 'client/src/index.css'), 'utf8');
    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('pointer: coarse'); // 40px touch targets
    expect(css).toContain('overflow-wrap: break-word');
    const html = fs.readFileSync(path.join(root, 'client/index.html'), 'utf8');
    expect(html).toContain('viewport-fit=cover');
    // Previously-overflowing rows wrap instead of pushing the page wide.
    const tasks = fs.readFileSync(path.join(root, 'client/src/pages/admin/AdminTasksPage.tsx'), 'utf8');
    expect(tasks).toContain('flex flex-wrap gap-2');
    const calendar = fs.readFileSync(path.join(root, 'client/src/pages/admin/AdminCalendarPage.tsx'), 'utf8');
    expect(calendar).toContain('flex flex-wrap items-center gap-1.5');
  });
});
