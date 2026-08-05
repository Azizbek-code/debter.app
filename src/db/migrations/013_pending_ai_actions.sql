CREATE TABLE IF NOT EXISTS pending_ai_actions (
  owner_id TEXT PRIMARY KEY,
  action_type TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  debtor_name TEXT NOT NULL,
  amount BIGINT NOT NULL,
  debt_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
