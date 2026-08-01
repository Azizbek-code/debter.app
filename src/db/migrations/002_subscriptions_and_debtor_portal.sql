-- Migration 002: Subscription System + Debtor Portal

-- Subscription Plans
CREATE TABLE subscription_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(50) NOT NULL UNIQUE,
    display_name VARCHAR(100) NOT NULL,
    price_monthly DECIMAL(10, 2) NOT NULL DEFAULT 0,
    price_yearly DECIMAL(10, 2) NOT NULL DEFAULT 0,
    currency VARCHAR(10) DEFAULT 'UZS',
    max_customers INTEGER DEFAULT 5,
    max_transactions_monthly INTEGER DEFAULT 50,
    max_ai_calls_monthly INTEGER DEFAULT 0,
    features JSONB DEFAULT '[]',
    is_active BOOLEAN DEFAULT true,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

-- User Subscriptions
CREATE TABLE subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES subscription_plans(id),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled', 'past_due')),
    billing_period VARCHAR(10) NOT NULL DEFAULT 'monthly' CHECK (billing_period IN ('monthly', 'yearly')),
    current_period_start TIMESTAMP NOT NULL DEFAULT NOW(),
    current_period_end TIMESTAMP NOT NULL,
    cancel_at_period_end BOOLEAN DEFAULT false,
    trial_ends_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Payment History
CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
    amount DECIMAL(10, 2) NOT NULL,
    currency VARCHAR(10) DEFAULT 'UZS',
    provider VARCHAR(30) NOT NULL CHECK (provider IN ('payme', 'click', 'uzum', 'manual', 'promo')),
    provider_transaction_id VARCHAR(255),
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'refunded')),
    metadata JSONB DEFAULT '{}',
    paid_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Usage Limits Tracking (monthly counters)
CREATE TABLE usage_counters (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    period_start DATE NOT NULL,
    customers_count INTEGER DEFAULT 0,
    transactions_count INTEGER DEFAULT 0,
    ai_calls_count INTEGER DEFAULT 0,
    UNIQUE(user_id, period_start)
);

-- Debtor Portal: Access Tokens (for debtors to view their debts)
CREATE TABLE debtor_access_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    token VARCHAR(64) NOT NULL UNIQUE,
    phone VARCHAR(50),
    is_active BOOLEAN DEFAULT true,
    last_accessed_at TIMESTAMP,
    expires_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Debtor Portal: Payment Requests (debtor requests to confirm payment)
CREATE TABLE debtor_payment_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    amount DECIMAL(15, 2) NOT NULL CHECK (amount > 0),
    proof_url VARCHAR(500),
    note TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Debtor Portal: Disputes
CREATE TABLE debtor_disputes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'rejected')),
    resolution TEXT,
    created_at TIMESTAMP DEFAULT NOW(),
    resolved_at TIMESTAMP
);

-- Insert default subscription plans
-- Idempotent: re-running syncs plan data instead of failing on the unique name.
INSERT INTO subscription_plans (name, display_name, price_monthly, price_yearly, max_customers, max_transactions_monthly, max_ai_calls_monthly, features, sort_order) VALUES
('free', 'Bepul', 0, 0, 5, 50, 10, '["manual_entry", "basic_reports"]', 1),
('basic', 'Asosiy', 29000, 290000, 50, 500, 50, '["manual_entry", "basic_reports", "ai_voice", "ai_receipt_scan", "reminders", "export"]', 2),
('pro', 'Professional', 69000, 690000, -1, -1, 200, '["manual_entry", "basic_reports", "ai_voice", "ai_receipt_scan", "ai_ledger_scan", "ai_chat", "reminders", "export", "analytics", "debtor_portal"]', 3),
('business', 'Biznes', 149000, 1490000, -1, -1, -1, '["manual_entry", "basic_reports", "ai_voice", "ai_receipt_scan", "ai_ledger_scan", "ai_chat", "reminders", "export", "analytics", "debtor_portal", "multi_branch", "team_management", "priority_support"]', 4)
ON CONFLICT (name) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  price_monthly = EXCLUDED.price_monthly,
  price_yearly = EXCLUDED.price_yearly,
  max_customers = EXCLUDED.max_customers,
  max_transactions_monthly = EXCLUDED.max_transactions_monthly,
  max_ai_calls_monthly = EXCLUDED.max_ai_calls_monthly,
  features = EXCLUDED.features,
  sort_order = EXCLUDED.sort_order;

-- Indexes
CREATE INDEX idx_subscriptions_user_id ON subscriptions(user_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);
CREATE INDEX idx_subscriptions_period_end ON subscriptions(current_period_end);
CREATE INDEX idx_payments_user_id ON payments(user_id);
CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_payments_provider ON payments(provider);
CREATE INDEX idx_usage_counters_user_period ON usage_counters(user_id, period_start);
CREATE INDEX idx_debtor_access_token ON debtor_access_tokens(token);
CREATE INDEX idx_debtor_access_customer ON debtor_access_tokens(customer_id);
CREATE INDEX idx_debtor_payment_requests_owner ON debtor_payment_requests(owner_id, status);
CREATE INDEX idx_debtor_disputes_owner ON debtor_disputes(owner_id, status);

-- Trigger for subscriptions updated_at
CREATE TRIGGER update_subscriptions_updated_at BEFORE UPDATE ON subscriptions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
