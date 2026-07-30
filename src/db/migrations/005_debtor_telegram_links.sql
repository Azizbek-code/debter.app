-- Debtor Telegram Links
-- Links Telegram users (debtors/customers) to shop owners via QR deep link
-- Flow: Shop QR → t.me/bot?start=shop_<owner_id> → auto-link → debtor sees own debts

CREATE TABLE debtor_telegram_links (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    telegram_id VARCHAR(100) NOT NULL,
    telegram_name VARCHAR(255),
    chat_id VARCHAR(100),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(telegram_id, owner_id)
);

CREATE INDEX idx_debtor_tg_links_telegram ON debtor_telegram_links(telegram_id);
CREATE INDEX idx_debtor_tg_links_owner ON debtor_telegram_links(owner_id);
CREATE INDEX idx_debtor_tg_links_customer ON debtor_telegram_links(customer_id);

CREATE TRIGGER update_debtor_tg_links_updated_at BEFORE UPDATE ON debtor_telegram_links
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
