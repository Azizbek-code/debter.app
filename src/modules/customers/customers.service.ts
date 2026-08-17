import { query } from '../../config/database';
import { encrypt, decrypt, encryptCustomer, isEncrypted } from '../../utils/encryption';

export class CustomersService {
  private async isEncryptionEnabled(ownerId: string): Promise<boolean> {
    const result = await query(
      'SELECT encryption_enabled FROM profiles WHERE id = $1',
      [ownerId]
    );
    return result.rows[0]?.encryption_enabled ?? false;
  }

  private decryptRow(row: any, ownerId: string): any {
    if (!row) return row;
    const result = { ...row };
    if (isEncrypted(row.name_encrypted)) {
      result.name = decrypt(row.name_encrypted, ownerId);
    }
    if (isEncrypted(row.phone_encrypted)) {
      result.phone = decrypt(row.phone_encrypted, ownerId);
    }
    if (isEncrypted(row.email_encrypted)) {
      result.email = decrypt(row.email_encrypted, ownerId);
    }
    if (isEncrypted(row.business_info_encrypted)) {
      result.business_info = decrypt(row.business_info_encrypted, ownerId);
    }
    if (isEncrypted(row.notes_encrypted)) {
      result.notes = decrypt(row.notes_encrypted, ownerId);
    }
    delete result.name_encrypted;
    delete result.phone_encrypted;
    delete result.email_encrypted;
    delete result.business_info_encrypted;
    delete result.notes_encrypted;
    return result;
  }

  async list(ownerId: string, search?: string, page: number = 1, limit: number = 20) {
    const offset = (page - 1) * limit;
    let sql = `
      SELECT c.*,
        (SELECT EXISTS(
          SELECT 1 FROM debtor_telegram_links dtl
          WHERE dtl.customer_id = c.id AND dtl.owner_id = $1
        )) as is_linked,
        COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid
      FROM customers c
      LEFT JOIN transactions t ON t.customer_id = c.id
      WHERE c.owner_id = $1 AND c.deleted_at IS NULL
    `;
    const params: any[] = [ownerId];
    let paramCount = 2;

    if (search) {
      sql += ` AND (c.name ILIKE $${paramCount} OR c.phone ILIKE $${paramCount} OR c.email ILIKE $${paramCount})`;
      params.push(`%${search}%`);
      paramCount++;
    }

    sql += ` GROUP BY c.id ORDER BY c.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await query(sql, params);

    // Count total
    let countSql = 'SELECT COUNT(*) FROM customers WHERE owner_id = $1 AND deleted_at IS NULL';
    const countParams: any[] = [ownerId];
    if (search) {
      countSql += ` AND (name ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2)`;
      countParams.push(`%${search}%`);
    }
    const countResult = await query(countSql, countParams);

    return {
      customers: result.rows.map(row => {
        const decrypted = this.decryptRow(row, ownerId);
        decrypted.total_debt = Math.round(parseFloat(decrypted.total_debt) || 0);
        decrypted.total_paid = Math.round(parseFloat(decrypted.total_paid) || 0);
        return decrypted;
      }),
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
    };
  }

  async getById(ownerId: string, customerId: string) {
    const result = await query(
      `SELECT c.*,
        (SELECT EXISTS(
          SELECT 1 FROM debtor_telegram_links dtl
          WHERE dtl.customer_id = c.id AND dtl.owner_id = $2
        )) as is_linked,
        COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid
       FROM customers c
       LEFT JOIN transactions t ON t.customer_id = c.id
       WHERE c.id = $1 AND c.owner_id = $2 AND c.deleted_at IS NULL
       GROUP BY c.id`,
      [customerId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    // Get transactions
    const transactions = await query(
      `SELECT * FROM transactions WHERE customer_id = $1 AND owner_id = $2 ORDER BY created_at DESC`,
      [customerId, ownerId]
    );

    const customer = this.decryptRow(result.rows[0], ownerId);
    customer.total_debt = Math.round(parseFloat(customer.total_debt) || 0);
    customer.total_paid = Math.round(parseFloat(customer.total_paid) || 0);
    const decryptedTx = transactions.rows.map(tx => this.decryptTransactionRow(tx, ownerId));

    return { ...customer, transactions: decryptedTx };
  }

  private decryptTransactionRow(row: any, ownerId: string): any {
    if (!row) return row;
    const result = { ...row };
    if (isEncrypted(row.amount_encrypted)) {
      result.amount = parseFloat(decrypt(row.amount_encrypted, ownerId));
      result.description = row.description_encrypted ? decrypt(row.description_encrypted, ownerId) : row.description;
    }
    delete result.amount_encrypted;
    delete result.description_encrypted;
    return result;
  }

  async create(ownerId: string, data: { name: string; email?: string; phone?: string; business_info?: string; notes?: string }) {
    const encEnabled = await this.isEncryptionEnabled(ownerId);

    if (encEnabled) {
      const enc = encryptCustomer(data, ownerId);
      const result = await query(
        `INSERT INTO customers (owner_id, name, email, phone, business_info, notes, name_encrypted, phone_encrypted, email_encrypted, business_info_encrypted, notes_encrypted)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          ownerId,
          data.name, // keep plaintext name for fuzzy search compatibility
          null, // plaintext email cleared
          null, // plaintext phone cleared
          null, // plaintext business_info cleared
          null, // plaintext notes cleared
          enc.name_encrypted,
          enc.phone_encrypted,
          enc.email_encrypted,
          enc.business_info_encrypted,
          enc.notes_encrypted,
        ]
      );
      return this.decryptRow(result.rows[0], ownerId);
    }

    const result = await query(
      `INSERT INTO customers (owner_id, name, email, phone, business_info, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [ownerId, data.name, data.email || null, data.phone || null, data.business_info || null, data.notes || null]
    );
    return result.rows[0];
  }

  async update(ownerId: string, customerId: string, data: Partial<{ name: string; email: string; phone: string; business_info: string; notes: string }>) {
    const encEnabled = await this.isEncryptionEnabled(ownerId);

    if (encEnabled) {
      const fields: string[] = [];
      const values: any[] = [];
      let paramCount = 1;

      if (data.name !== undefined) {
        fields.push(`name = $${paramCount}`, `name_encrypted = $${paramCount + 1}`);
        values.push(data.name, encrypt(data.name, ownerId));
        paramCount += 2;
      }
      if (data.phone !== undefined) {
        fields.push(`phone = $${paramCount}`, `phone_encrypted = $${paramCount + 1}`);
        values.push(null, data.phone ? encrypt(data.phone, ownerId) : null);
        paramCount += 2;
      }
      if (data.email !== undefined) {
        fields.push(`email = $${paramCount}`, `email_encrypted = $${paramCount + 1}`);
        values.push(null, data.email ? encrypt(data.email, ownerId) : null);
        paramCount += 2;
      }
      if (data.business_info !== undefined) {
        fields.push(`business_info = $${paramCount}`, `business_info_encrypted = $${paramCount + 1}`);
        values.push(null, data.business_info ? encrypt(data.business_info, ownerId) : null);
        paramCount += 2;
      }
      if (data.notes !== undefined) {
        fields.push(`notes = $${paramCount}`, `notes_encrypted = $${paramCount + 1}`);
        values.push(null, data.notes ? encrypt(data.notes, ownerId) : null);
        paramCount += 2;
      }

      if (fields.length === 0) {
        return this.getById(ownerId, customerId);
      }

      values.push(customerId, ownerId);
      const result = await query(
        `UPDATE customers SET ${fields.join(', ')} WHERE id = $${paramCount} AND owner_id = $${paramCount + 1} AND deleted_at IS NULL RETURNING *`,
        values
      );

      if (result.rows.length === 0) {
        throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
      }

      return this.decryptRow(result.rows[0], ownerId);
    }

    // Plaintext path
    const fields: string[] = [];
    const values: any[] = [];
    let paramCount = 1;

    const encryptedCounterparts: Record<string, string> = {
      name: 'name_encrypted',
      phone: 'phone_encrypted',
      email: 'email_encrypted',
      business_info: 'business_info_encrypted',
      notes: 'notes_encrypted',
    };

    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        fields.push(`${key} = $${paramCount}`);
        values.push(value || null);
        paramCount++;
        if (encryptedCounterparts[key]) {
          fields.push(`${encryptedCounterparts[key]} = NULL`);
        }
      }
    }

    if (fields.length === 0) {
      return this.getById(ownerId, customerId);
    }

    values.push(customerId, ownerId);
    const sql = `UPDATE customers SET ${fields.join(', ')} WHERE id = $${paramCount} AND owner_id = $${paramCount + 1} AND deleted_at IS NULL RETURNING *`;
    const result = await query(sql, values);

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async delete(ownerId: string, customerId: string) {
    const result = await query(
      `UPDATE customers SET deleted_at = NOW() WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL RETURNING id`,
      [customerId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }
  }
}
