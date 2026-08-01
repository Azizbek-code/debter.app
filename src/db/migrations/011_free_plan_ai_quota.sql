-- Migration 011: Give the free plan a small monthly AI quota
-- Previously free plan had max_ai_calls_monthly = 0, which blocked every
-- AI feature (voice, receipt/ledger scan, insights, AI chat) with 403.
-- Idempotent: safe to re-run.
UPDATE subscription_plans
SET max_ai_calls_monthly = 10
WHERE name = 'free'
  AND is_active = true;
