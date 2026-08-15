-- Migration 015: Daily morning reminder system
-- User-facing reminder preferences on profiles
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reminder_time VARCHAR(5) NOT NULL DEFAULT '09:00';

-- Extra (bonus) transactions granted by retention campaigns (e.g. 7-day churn gift)
ALTER TABLE usage_counters
  ADD COLUMN IF NOT EXISTS bonus_transactions INTEGER NOT NULL DEFAULT 0;

-- Log of every automated message we send so jobs never double-send
CREATE TABLE IF NOT EXISTS daily_reminder_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type VARCHAR(30) NOT NULL CHECK (type IN ('morning', 'evening', 'weekly', 'churn', 'new_user')),
  message TEXT,
  metadata JSONB DEFAULT '{}',
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_daily_reminder_logs_user_type ON daily_reminder_logs(user_id, type);
CREATE INDEX IF NOT EXISTS idx_daily_reminder_logs_sent_at ON daily_reminder_logs(sent_at);
