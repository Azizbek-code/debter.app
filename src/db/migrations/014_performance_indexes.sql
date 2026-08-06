-- Composite indexes for the hottest query patterns (dashboard, debts list,
-- AI chat context, overdue aggregations). Reduces repeated scans and
-- correlated-subquery cost on the transactions table.

CREATE INDEX IF NOT EXISTS idx_transactions_owner_type_created
  ON transactions(owner_id, type, created_at);

CREATE INDEX IF NOT EXISTS idx_transactions_customer_owner_type_created
  ON transactions(customer_id, owner_id, type, created_at);

CREATE INDEX IF NOT EXISTS idx_customers_owner_deleted
  ON customers(owner_id, deleted_at);

CREATE INDEX IF NOT EXISTS idx_reminders_owner_status
  ON reminders(owner_id, status);

CREATE INDEX IF NOT EXISTS idx_api_usage_owner_service
  ON api_usage_tracker(owner_id, service);
