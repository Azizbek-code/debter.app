import { query } from '../../config/database';
import crypto from 'crypto';

export class EncryptionService {
  async storePublicKey(
    userId: string,
    publicKeyJWK: Record<string, any>,
    encryptedPrivateKeyBlob: string,
    keyVersion?: number
  ): Promise<{ id: string; key_version: number }> {
    // Determine key version
    let version = keyVersion;
    if (!version) {
      const versionResult = await query(
        'SELECT COALESCE(MAX(key_version), 0) + 1 as next_version FROM user_encryption_keys WHERE user_id = $1',
        [userId]
      );
      version = parseInt(versionResult.rows[0].next_version);
    }

    const result = await query(
      `INSERT INTO user_encryption_keys (user_id, public_key_jwk, encrypted_private_key, key_version)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, key_version) DO UPDATE SET
         public_key_jwk = EXCLUDED.public_key_jwk,
         encrypted_private_key = EXCLUDED.encrypted_private_key,
         updated_at = NOW()
       RETURNING id, key_version`,
      [userId, JSON.stringify(publicKeyJWK), encryptedPrivateKeyBlob, version]
    );

    return result.rows[0];
  }

  async getPublicKey(userId: string): Promise<{
    public_key_jwk: Record<string, any>;
    key_version: number;
    created_at: string;
  } | null> {
    const result = await query(
      `SELECT public_key_jwk, key_version, created_at
       FROM user_encryption_keys
       WHERE user_id = $1
       ORDER BY key_version DESC
       LIMIT 1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    return result.rows[0];
  }

  async recoverKeys(userId: string): Promise<{
    encrypted_private_key: string;
    public_key_jwk: Record<string, any>;
    key_version: number;
  } | null> {
    const result = await query(
      `SELECT encrypted_private_key, public_key_jwk, key_version
       FROM user_encryption_keys
       WHERE user_id = $1
       ORDER BY key_version DESC
       LIMIT 1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    return result.rows[0];
  }

  async storeEncryptedTransaction(
    ownerId: string,
    data: {
      customer_id: string;
      encrypted_blob: string;
      iv: string;
      type: 'debt' | 'payment';
      amount: number;
      due_date?: string;
    }
  ) {
    const result = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source, due_date)
       VALUES ($1, $2, $3, $4, $5, 'encrypted', $6)
       RETURNING *`,
      [ownerId, data.customer_id, data.amount, data.type, `E2E:${data.encrypted_blob}|IV:${data.iv}`, data.due_date || null]
    );

    return result.rows[0];
  }

  async getEncryptedTransactions(ownerId: string, customerId?: string) {
    let sql = `SELECT t.*, c.name as customer_name
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.owner_id = $1 AND t.source = 'encrypted'`;
    const params: any[] = [ownerId];

    if (customerId) {
      sql += ` AND t.customer_id = $2`;
      params.push(customerId);
    }

    sql += ` ORDER BY t.created_at DESC LIMIT 50`;
    const result = await query(sql, params);
    return result.rows;
  }

  generateServerSideEncryptionKey(): { key: string; iv: string } {
    const key = crypto.randomBytes(32).toString('hex');
    const iv = crypto.randomBytes(16).toString('hex');
    return { key, iv };
  }
}
