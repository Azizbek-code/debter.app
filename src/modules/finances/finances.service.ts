import { query } from '../../config/database';

export interface CreateCashEntry {
  type: 'income' | 'expense';
  amount: number;
  category?: string;
  description?: string;
  occurred_on?: string;
}

export class FinancesService {
  async create(ownerId: string, data: CreateCashEntry) {
    const result = await query(
      `INSERT INTO owner_cash_entries (owner_id, type, amount, category, description, occurred_on)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE))
       RETURNING id, type, amount, category, description, occurred_on, created_at`,
      [ownerId, data.type, data.amount, data.category || null, data.description || null, data.occurred_on || null]
    );
    return result.rows[0];
  }

  async list(ownerId: string, filters: {
    type?: 'income' | 'expense';
    from?: string;
    to?: string;
    limit: number;
  }) {
    const values: unknown[] = [ownerId];
    const conditions = ['owner_id = $1'];

    if (filters.type) {
      values.push(filters.type);
      conditions.push(`type = $${values.length}`);
    }
    if (filters.from) {
      values.push(filters.from);
      conditions.push(`occurred_on >= $${values.length}::date`);
    }
    if (filters.to) {
      values.push(filters.to);
      conditions.push(`occurred_on <= $${values.length}::date`);
    }
    values.push(filters.limit);

    const result = await query(
      `SELECT id, type, amount, category, description, occurred_on, created_at
       FROM owner_cash_entries
       WHERE ${conditions.join(' AND ')}
       ORDER BY occurred_on DESC, created_at DESC
       LIMIT $${values.length}`,
      values
    );
    return result.rows;
  }

  async summary(ownerId: string, period: { from?: string; to?: string } = {}) {
    const result = await query(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expenses
       FROM owner_cash_entries
       WHERE owner_id = $1
         AND ($2::date IS NULL OR occurred_on >= $2::date)
         AND ($3::date IS NULL OR occurred_on <= $3::date)`,
      [ownerId, period.from || null, period.to || null]
    );
    const income = Number(result.rows[0]?.income || 0);
    const expenses = Number(result.rows[0]?.expenses || 0);
    return { income, expenses, balance: income - expenses };
  }

  async delete(ownerId: string, entryId: string) {
    const result = await query(
      `DELETE FROM owner_cash_entries
       WHERE id = $1 AND owner_id = $2
       RETURNING id`,
      [entryId, ownerId]
    );
    return result.rows[0] || null;
  }
}