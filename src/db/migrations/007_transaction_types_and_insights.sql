-- Add transaction_type column for more granular tracking
ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_type_check;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_type_check CHECK (type IN ('debt', 'payment'));

-- Add source tracking for voice commands
ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS ai_processed BOOLEAN DEFAULT false;

-- Create customer_insights table for AI risk analysis
CREATE TABLE IF NOT EXISTS customer_insights (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    risk_level VARCHAR(20) NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
    repayment_probability DECIMAL(5, 2) CHECK (repayment_probability >= 0 AND repayment_probability <= 100),
    avg_repayment_days INTEGER,
    total_debt_amount DECIMAL(15, 2) DEFAULT 0,
    total_paid_amount DECIMAL(15, 2) DEFAULT 0,
    last_payment_date TIMESTAMP,
    insights_json JSONB DEFAULT '{}',
    calculated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(owner_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_insights_owner ON customer_insights(owner_id);
CREATE INDEX IF NOT EXISTS idx_customer_insights_risk ON customer_insights(owner_id, risk_level);
