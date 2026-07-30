-- Server-side at-rest encryption support
-- Encrypted columns store "enc:iv:authTag:ciphertext" format

-- Add encryption flag to profiles (TRUE for all new users)
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS encryption_enabled BOOLEAN NOT NULL DEFAULT true;

-- Update existing users to FALSE (they haven't been migrated yet)
UPDATE profiles SET encryption_enabled = false WHERE encryption_enabled = true;

-- Customers: add encrypted columns alongside plaintext
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS name_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS phone_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS email_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS business_info_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS notes_encrypted TEXT;

-- Transactions: add encrypted columns alongside plaintext
ALTER TABLE transactions
  ADD COLUMN IF NOT EXISTS amount_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS description_encrypted TEXT;

-- Index for querying encryption status
CREATE INDEX IF NOT EXISTS idx_profiles_encryption ON profiles(encryption_enabled);
