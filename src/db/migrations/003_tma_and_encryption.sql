-- TMA and E2EE Support Migration

-- User encryption keys for E2EE
CREATE TABLE user_encryption_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    public_key_jwk JSONB NOT NULL,
    encrypted_private_key TEXT NOT NULL, -- encrypted with user's recovery passphrase
    key_version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(user_id, key_version)
);

-- Encrypted data store (for E2EE blobs)
CREATE TABLE encrypted_data (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    data_type VARCHAR(50) NOT NULL, -- 'transaction', 'customer_note', etc.
    reference_id UUID, -- optional link to original record
    encrypted_blob TEXT NOT NULL, -- AES-GCM encrypted data
    iv TEXT NOT NULL, -- initialization vector
    created_at TIMESTAMP DEFAULT NOW()
);

-- Offline sync queue
CREATE TABLE offline_sync_queue (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    owner_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    client_id VARCHAR(100) NOT NULL, -- client-generated unique ID to prevent duplicates
    action VARCHAR(20) NOT NULL, -- 'create_debt', 'create_payment', etc.
    payload JSONB NOT NULL,
    synced_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(owner_id, client_id)
);

CREATE INDEX idx_encryption_keys_user ON user_encryption_keys(user_id);
CREATE INDEX idx_encrypted_data_owner ON encrypted_data(owner_id);
CREATE INDEX idx_encrypted_data_type ON encrypted_data(owner_id, data_type);
CREATE INDEX idx_offline_sync_owner ON offline_sync_queue(owner_id);

CREATE TRIGGER update_encryption_keys_updated_at BEFORE UPDATE ON user_encryption_keys
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
