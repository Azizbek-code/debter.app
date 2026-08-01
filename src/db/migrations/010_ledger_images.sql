CREATE TABLE IF NOT EXISTS ledger_images (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id TEXT NOT NULL,
  customer_id TEXT,
  image_url TEXT NOT NULL,
  image_key TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_images_user_id ON ledger_images(user_id);
CREATE INDEX IF NOT EXISTS idx_ledger_images_user_customer ON ledger_images(user_id, customer_id);
