-- Remove purchase/subscribe trial config (signup org trial is unchanged).
-- Safe to re-run. Apply as creativecloud on Contabo.

-- Stop any code path that still reads these keys from granting a purchase trial.
DELETE FROM billing_platform_config
WHERE key IN ('trial_days', 'trial_inspection_credits', 'trial_sms_credits');

-- Clear local purchase-trial markers. Stripe-side trials are ended by the app webhook/checkout path.
UPDATE billing_subscriptions
SET
  status = CASE WHEN status = 'trialing' THEN 'active' ELSE status END,
  trial_end = NULL,
  updated_at = NOW()
WHERE status = 'trialing' OR trial_end IS NOT NULL;

-- Default for new rows should not be trialing (matches Drizzle schema).
ALTER TABLE billing_subscriptions
  ALTER COLUMN status SET DEFAULT 'incomplete';
