-- Audit log for every AI-driven write action (voice insert, chat close/delete,
-- batch scan confirm). Lets us trace "who did what, when, with which command"
-- whenever reported numbers look wrong. Written best-effort — a failing audit
-- write must never roll back the main operation.
CREATE TABLE IF NOT EXISTS ai_action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  source TEXT NOT NULL,
  request_text TEXT,
  payload JSONB NOT NULL,
  success BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_action_logs_owner_time
  ON ai_action_logs (owner_id, created_at DESC);
