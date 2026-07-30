-- Migration 009: Cross-shop reputation system
-- Principle: ONLY aggregated numbers, NO personal data (name/phone/shop names)
-- Data shown ONLY when consent_given = true

-- Reputation consent: debtor opts in/out of sharing their score across shops
CREATE TABLE reputation_consents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    telegram_id BIGINT NOT NULL UNIQUE,
    consent_given BOOLEAN NOT NULL DEFAULT false,
    consent_given_at TIMESTAMP,
    consent_revoked_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Reputation scores: cached/materialized daily calculation
-- Contains ONLY aggregated numbers, never names/phones/shop identifiers
CREATE TABLE reputation_scores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    telegram_id BIGINT NOT NULL UNIQUE REFERENCES reputation_consents(telegram_id),
    total_debts_count INTEGER NOT NULL DEFAULT 0,
    closed_debts_count INTEGER NOT NULL DEFAULT 0,
    on_time_payments_count INTEGER NOT NULL DEFAULT 0,
    late_payments_count INTEGER NOT NULL DEFAULT 0,
    avg_delay_days DECIMAL(10, 2),
    score DECIMAL(5, 2) CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
    shops_count INTEGER NOT NULL DEFAULT 0,
    calculation_version INTEGER NOT NULL DEFAULT 1,
    last_calculated_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_reputation_consents_telegram ON reputation_consents(telegram_id);
CREATE INDEX idx_reputation_consents_given ON reputation_consents(consent_given) WHERE consent_given = true;
CREATE INDEX idx_reputation_scores_telegram ON reputation_scores(telegram_id);
CREATE INDEX idx_reputation_scores_score ON reputation_scores(score) WHERE score IS NOT NULL;

-- Triggers for updated_at
CREATE TRIGGER update_reputation_consents_updated_at BEFORE UPDATE ON reputation_consents
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_reputation_scores_updated_at BEFORE UPDATE ON reputation_scores
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
