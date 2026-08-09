import { query, transaction } from '../../config/database';
import { encrypt, decrypt, encryptTransaction, isEncrypted } from '../../utils/encryption';
import { getOutstandingBalance, assertPaymentWithinBalance } from '../../utils/debtBalance';
import { CustomersService } from '../customers/customers.service';
import { checkLimit } from '../subscription/subscription.service';

const customersService = new CustomersService();

export class DebtsService {
  private async isEncryptionEnabled(ownerId: string): Promise<boolean> {
    const result = await query(
      'SELECT encryption_enabled FROM profiles WHERE id = $1',
      [ownerId]
    );
    return result.rows[0]?.encryption_enabled ?? false;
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

  private decryptCustomerFields(row: any, ownerId: string): any {
    if (!row) return row;
    const result = { ...row };
    if (isEncrypted(row.name_encrypted)) {
      result.customer_name = decrypt(row.name_encrypted, ownerId);
      if (row.phone_encrypted) result.customer_phone = decrypt(row.phone_encrypted, ownerId);
      if (row.email_encrypted) result.customer_email = decrypt(row.email_encrypted, ownerId);
    }
    delete result.name_encrypted;
    delete result.phone_encrypted;
    delete result.email_encrypted;
    delete result.business_info_encrypted;
    delete result.notes_encrypted;
    return result;
  }

  async list(ownerId: string, filters: { customer_id?: string; status?: string; page?: number; limit?: number }) {
    const { customer_id, status, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [ownerId];

    let innerWhere = `WHERE t.owner_id = $1 AND t.type = 'debt'`;
    if (customer_id) {
      innerWhere += ` AND t.customer_id = $${params.length + 1}`;
      params.push(customer_id);
    }

    const paidSubquery = `(SELECT COALESCE(SUM(p.amount), 0) FROM transactions p
       WHERE p.customer_id = t.customer_id AND p.owner_id = t.owner_id AND p.type = 'payment'
       AND p.created_at >= t.created_at)`;

    let sql = `
      SELECT sub.* FROM (
        SELECT t.id, t.customer_id, t.amount, t.amount_encrypted, t.type, t.description, t.description_encrypted, t.source, t.due_date, t.created_at,
          c.name as customer_name, c.phone as customer_phone, c.name_encrypted, c.phone_encrypted,
          ${paidSubquery} as paid_amount,
          CASE
            WHEN ${paidSubquery} >= t.amount THEN 'paid'
            WHEN t.due_date IS NOT NULL AND t.due_date < CURRENT_DATE THEN 'overdue'
            WHEN t.due_date IS NOT NULL AND t.due_date <= (CURRENT_DATE + 3) THEN 'upcoming'
            ELSE 'active'
          END as debt_status
        FROM transactions t
        JOIN customers c ON c.id = t.customer_id
        ${innerWhere}
      ) sub
    `;

    const statusFilters: Record<string, string> = {
      active: `sub.debt_status <> 'paid'`,
      paid: `sub.debt_status = 'paid'`,
      overdue: `sub.debt_status = 'overdue'`,
      upcoming: `sub.debt_status = 'upcoming'`,
    };

    if (status && status !== 'all' && statusFilters[status]) {
      sql += ` WHERE ${statusFilters[status]}`;
    }

    sql += ` ORDER BY sub.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const result = await query(sql, params);

    // Count
    let countSql = `SELECT COUNT(*) FROM transactions t WHERE t.owner_id = $1 AND t.type = 'debt'`;
    const countParams: any[] = [ownerId];
    if (customer_id) {
      countSql += ` AND t.customer_id = $2`;
      countParams.push(customer_id);
    }
    const countResult = await query(countSql, countParams);

    return {
      debts: result.rows.map(row => this.decryptCustomerFields(this.decryptTransactionRow(row, ownerId), ownerId)),
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
    };
  }

  async getById(ownerId: string, debtId: string) {
    const result = await query(
      `SELECT t.*, t.amount_encrypted, t.description_encrypted,
        c.name as customer_name, c.phone as customer_phone, c.email as customer_email,
        c.name_encrypted, c.phone_encrypted, c.email_encrypted
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       WHERE t.id = $1 AND t.owner_id = $2 AND t.type = 'debt'`,
      [debtId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Qarz topilmadi'), { statusCode: 404 });
    }

    const payments = await query(
      `SELECT *, amount_encrypted, description_encrypted FROM transactions
       WHERE customer_id = $1 AND owner_id = $2 AND type = 'payment' AND created_at >= $3
       ORDER BY created_at DESC`,
      [result.rows[0].customer_id, ownerId, result.rows[0].created_at]
    );

    const debt = this.decryptCustomerFields(this.decryptTransactionRow(result.rows[0], ownerId), ownerId);
    const decryptedPayments = payments.rows.map(row => this.decryptTransactionRow(row, ownerId));

    return { ...debt, payments: decryptedPayments };
  }

  async quickCreate(
    ownerId: string,
    data: { customer_name: string; amount: number; description?: string; due_date?: string; phone?: string; source?: string }
  ) {
    const name = data.customer_name.trim();

    const existing = await query(
      `SELECT id FROM customers
       WHERE owner_id = $1 AND deleted_at IS NULL AND LOWER(name) = LOWER($2)
       LIMIT 1`,
      [ownerId, name]
    );

    let customerId: string;
    let customerCreated = false;

    if (existing.rows.length > 0) {
      customerId = existing.rows[0].id;
    } else {
      const allowed = await checkLimit(ownerId, 'customers_count');
      if (!allowed) {
        throw Object.assign(new Error('Mijozlar limiti tugagan. Obunani yangilang.'), { statusCode: 403 });
      }
      const customer = await customersService.create(ownerId, { name, phone: data.phone });
      customerId = customer.id;
      customerCreated = true;
    }

    const debt = await this.create(ownerId, {
      customer_id: customerId,
      amount: data.amount,
      description: data.description,
      due_date: data.due_date,
      source: data.source || 'manual',
    });

    return { ...debt, customer_created: customerCreated };
  }

  async create(ownerId: string, data: { customer_id: string; amount: number; description?: string; due_date?: string; source?: string }) {
    const customerCheck = await query(
      'SELECT id FROM customers WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
      [data.customer_id, ownerId]
    );

    if (customerCheck.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    const encEnabled = await this.isEncryptionEnabled(ownerId);

    if (encEnabled) {
      const enc = encryptTransaction(data, ownerId);
      const result = await query(
        `INSERT INTO transactions (owner_id, customer_id, amount, amount_encrypted, type, description, description_encrypted, source, due_date)
         VALUES ($1, $2, $3, $4, 'debt', $5, $6, $7, $8)
         RETURNING *`,
        [
          ownerId,
          data.customer_id,
          data.amount, // keep plaintext amount for aggregate queries
          enc.amount_encrypted,
          null, // plaintext description cleared
          enc.description_encrypted,
          data.source || 'manual',
          data.due_date || null,
        ]
      );
      return this.decryptTransactionRow(result.rows[0], ownerId);
    }

    const result = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source, due_date)
       VALUES ($1, $2, $3, 'debt', $4, $5, $6)
       RETURNING *`,
      [ownerId, data.customer_id, data.amount, data.description || null, data.source || 'manual', data.due_date || null]
    );

    return result.rows[0];
  }

  async addPaymentForCustomer(ownerId: string, data: { customer_id: string; amount: number; description?: string }) {
    const customerCheck = await query(
      'SELECT id FROM customers WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
      [data.customer_id, ownerId]
    );

    if (customerCheck.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    // A payment can never exceed the customer's outstanding balance.
    const balance = await getOutstandingBalance(ownerId, data.customer_id);
    assertPaymentWithinBalance(data.amount, balance);

    const encEnabled = await this.isEncryptionEnabled(ownerId);

    if (encEnabled) {
      const enc = encryptTransaction(data, ownerId);
      const result = await query(
        `INSERT INTO transactions (owner_id, customer_id, amount, amount_encrypted, type, description, description_encrypted, source)
         VALUES ($1, $2, $3, $4, 'payment', $5, $6, 'manual')
         RETURNING *`,
        [ownerId, data.customer_id, data.amount, enc.amount_encrypted, null, enc.description_encrypted]
      );
      return this.decryptTransactionRow(result.rows[0], ownerId);
    }

    const result = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
       VALUES ($1, $2, $3, 'payment', $4, 'manual')
       RETURNING *`,
      [ownerId, data.customer_id, data.amount, data.description || null]
    );

    return result.rows[0];
  }

  async addPayment(ownerId: string, debtId: string, data: { amount: number; description?: string }) {
    const debt = await query(
      'SELECT * FROM transactions WHERE id = $1 AND owner_id = $2 AND type = $3',
      [debtId, ownerId, 'debt']
    );

    if (debt.rows.length === 0) {
      throw Object.assign(new Error('Qarz topilmadi'), { statusCode: 404 });
    }

    // A payment on a specific debt can never exceed what is still owed on it.
    const remainingRes = await query(
      `SELECT t.amount - COALESCE((
         SELECT SUM(p.amount) FROM transactions p
         WHERE p.customer_id = t.customer_id AND p.owner_id = t.owner_id
           AND p.type = 'payment' AND p.created_at >= t.created_at), 0) as remaining
       FROM transactions t WHERE t.id = $1 AND t.owner_id = $2`,
      [debtId, ownerId]
    );
    const remaining = parseInt(remainingRes.rows[0]?.remaining || 0, 10);
    assertPaymentWithinBalance(data.amount, remaining);

    const encEnabled = await this.isEncryptionEnabled(ownerId);
    const description = data.description || `Qarz #${debtId} uchun to'lov`;

    if (encEnabled) {
      const enc = encryptTransaction({ amount: data.amount, description }, ownerId);
      const result = await query(
        `INSERT INTO transactions (owner_id, customer_id, amount, amount_encrypted, type, description, description_encrypted, source)
         VALUES ($1, $2, $3, $4, 'payment', $5, $6, 'manual')
         RETURNING *`,
        [ownerId, debt.rows[0].customer_id, data.amount, enc.amount_encrypted, null, enc.description_encrypted]
      );
      return this.decryptTransactionRow(result.rows[0], ownerId);
    }

    const result = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
       VALUES ($1, $2, $3, 'payment', $4, 'manual')
       RETURNING *`,
      [ownerId, debt.rows[0].customer_id, data.amount, description]
    );

    return result.rows[0];
  }

  async delete(ownerId: string, debtId: string) {
    const result = await query(
      'DELETE FROM transactions WHERE id = $1 AND owner_id = $2 RETURNING id',
      [debtId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Tranzaksiya topilmadi'), { statusCode: 404 });
    }
  }
}
