-- 7-day free trial for all users (new and existing).
-- trial_ends_at defaults to NOW()+7 days so:
--   * existing rows get a trial from migration time;
--   * newly created profiles automatically receive a trial too.

ALTER TABLE profiles ADD COLUMN trial_ends_at TIMESTAMPTZ DEFAULT NOW() + INTERVAL '7 days';

CREATE INDEX idx_profiles_trial ON profiles(trial_ends_at);
