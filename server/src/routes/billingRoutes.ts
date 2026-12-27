import { Router, type Request } from 'express';
import { DB } from '../db/database.js';
import { AppConfig } from '../config/env.js';
import { TRIAL_DAYS, publicPlans } from '../config/plans.js';
import { demoMode, freeMode, handleStripeEvent, verifyStripeSignature } from '../services/billingService.js';

/**
 * Public pricing + Stripe webhook. The webhook route MUST receive the raw
 * request body for signature verification — app.ts mounts express.raw() for
 * /api/billing/webhook before the JSON parser.
 *
 * Signature policy: when STRIPE_WEBHOOK_SECRET is configured the signature
 * is always verified. Unsigned events are accepted ONLY in demo mode (no
 * STRIPE_SECRET_KEY), so local/demo testing works; a live key without a
 * webhook secret rejects events rather than trusting them.
 */
export function createBillingRoutes(db: DB, config: AppConfig): Router {
  const router = Router();

  router.get('/plans', (_req, res) => {
    res.json({
      currency: 'GBP',
      freeMode: freeMode(config),
      trialDays: TRIAL_DAYS,
      trialNote: `${TRIAL_DAYS}-day free trial, no card required. Prices are per employee per month; annual billing is charged once a year, monthly billing is +20%.`,
      plans: publicPlans(),
    });
  });

  router.post('/webhook', async (req: Request, res) => {
    try {
      const rawBody: Buffer = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}), 'utf8');
      const secret = config.stripeWebhookSecret || '';
      if (secret) {
        const signature = String(req.headers['stripe-signature'] || '');
        if (!verifyStripeSignature(rawBody, signature, secret)) {
          res.status(400).json({ error: 'Invalid webhook signature' });
          return;
        }
      } else if (!demoMode(config)) {
        res.status(503).json({ error: 'STRIPE_WEBHOOK_SECRET is not configured; refusing unsigned webhook' });
        return;
      }
      let event: any;
      try {
        event = JSON.parse(rawBody.toString('utf8'));
      } catch {
        res.status(400).json({ error: 'Invalid JSON payload' });
        return;
      }
      const result = await handleStripeEvent(db, config, event);
      res.json({ received: true, ...result });
    } catch (err) {
      // 500 makes Stripe retry; handler is idempotent via billing_events.
      res.status(500).json({ error: 'Webhook handling failed' });
    }
  });

  return router;
}
