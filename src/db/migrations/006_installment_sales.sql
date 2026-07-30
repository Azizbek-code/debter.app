-- Nasiya savdo (installment) va Murobaha contracts

CREATE TABLE installment_contracts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,

    -- Contract type
    type VARCHAR(20) NOT NULL CHECK (type IN ('nasiya', 'murobaha')),

    -- Product/service info
    product_name VARCHAR(500) NOT NULL,
    product_description TEXT,

    -- Pricing
    original_price DECIMAL(15, 2) NOT NULL,
    markup_amount DECIMAL(15, 2) DEFAULT 0, -- murobaha uchun ustama
    total_price DECIMAL(15, 2) NOT NULL, -- original + markup
    down_payment DECIMAL(15, 2) DEFAULT 0, -- oldindan to'lov
    remaining_amount DECIMAL(15, 2) NOT NULL, -- qoldiq qarz

    -- Installment terms
    installment_count INTEGER NOT NULL, -- necha oyga
    installment_amount DECIMAL(15, 2) NOT NULL, -- oylik to'lov
    payment_day INTEGER DEFAULT 1 CHECK (payment_day BETWEEN 1 AND 28), -- har oyning nechasi

    -- Dates
    contract_date DATE NOT NULL DEFAULT CURRENT_DATE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,

    -- Status
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'completed', 'overdue', 'cancelled')),

    -- Contract document
    contract_number VARCHAR(50),
    notes TEXT,

    -- Witness/guarantor (kafil)
    guarantor_name VARCHAR(255),
    guarantor_phone VARCHAR(50),
    guarantor_id_number VARCHAR(50),

    -- Customer ID info (for contract)
    customer_passport VARCHAR(20),
    customer_address TEXT,

    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Installment payments schedule
CREATE TABLE installment_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    contract_id UUID NOT NULL REFERENCES installment_contracts(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,

    payment_number INTEGER NOT NULL, -- 1, 2, 3...
    due_date DATE NOT NULL,
    amount DECIMAL(15, 2) NOT NULL,

    -- Payment tracking
    paid_amount DECIMAL(15, 2) DEFAULT 0,
    paid_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'partial', 'overdue', 'skipped')),

    notes TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Contract templates for quick creation
CREATE TABLE contract_templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(20) NOT NULL CHECK (type IN ('nasiya', 'murobaha')),
    default_installment_count INTEGER DEFAULT 6,
    default_markup_percent DECIMAL(5, 2) DEFAULT 0,
    template_text TEXT, -- ahtnoma matni
    created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_contracts_owner ON installment_contracts(owner_id);
CREATE INDEX idx_contracts_customer ON installment_contracts(customer_id);
CREATE INDEX idx_contracts_status ON installment_contracts(owner_id, status);
CREATE INDEX idx_contracts_type ON installment_contracts(owner_id, type);
CREATE INDEX idx_payments_contract ON installment_payments(contract_id);
CREATE INDEX idx_payments_due_date ON installment_payments(due_date, status);
CREATE INDEX idx_payments_owner ON installment_payments(owner_id);
CREATE INDEX idx_templates_owner ON contract_templates(owner_id);

CREATE TRIGGER update_contracts_updated_at BEFORE UPDATE ON installment_contracts
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
