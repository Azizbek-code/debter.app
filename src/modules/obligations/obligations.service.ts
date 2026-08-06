import { query } from '../../config/database';

function currentPeriod(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

interface ObligationData {
  name: string;
  amount: number;
  category?: string | null;
  due_day?: number;
}

export class ObligationsService {
  async list(ownerId: string) {
    const period = currentPeriod();
    const result = await query(
      `SELECT o.id, o.name, o.amount, o.category, o.due_day, o.active, o.created_at,
              COALESCE(p.paid_amount, 0) as paid_amount, p.paid_at
       FROM obligations o
       LEFT JOIN (
         SELECT obligation_id, SUM(amount) as paid_amount, MAX(paid_at) as paid_at
         FROM obligation_payments
         WHERE period = $2
         GROUP BY obligation_id
       ) p ON p.obligation_id = o.id
       WHERE o.owner_id = $1
       ORDER BY o.created_at DESC`,
      [ownerId, period]
    );

    return result.rows.map((r) => ({
      id: r.id,
      name: r.name,
      amount: parseInt(r.amount, 10),
      category: r.category,
      due_day: r.due_day,
      active: r.active,
      created_at: r.created_at,
      paid_this_month: parseInt(r.paid_amount, 10) > 0,
      paid_amount_this_month: parseInt(r.paid_amount, 10),
      paid_at: r.paid_at,
    }));
  }

  async getSummary(ownerId: string) {
    const period = currentPeriod();
    const total = await query(
      'SELECT COALESCE(SUM(amount), 0) as total FROM obligations WHERE owner_id = $1 AND active = TRUE',
      [ownerId]
    );
    const paid = await query(
      'SELECT COALESCE(SUM(amount), 0) as paid FROM obligation_payments WHERE owner_id = $1 AND period = $2',
      [ownerId, period]
    );

    const monthTotal = parseInt(total.rows[0].total, 10);
    const monthPaid = parseInt(paid.rows[0].paid, 10);
    return {
      month_total: monthTotal,
      month_paid: monthPaid,
      month_remaining: Math.max(0, monthTotal - monthPaid),
    };
  }

  async create(ownerId: string, data: ObligationData) {
    const result = await query(
      `INSERT INTO obligations (owner_id, name, amount, category, due_day)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [ownerId, data.name.trim(), data.amount, data.category || null, data.due_day ?? 1]
    );
    return this.serialize(result.rows[0]);
  }

  async update(ownerId: string, id: string, data: Partial<ObligationData>) {
    const fields: string[] = [];
    const values: any[] = [];
    let paramCount = 1;

    if (data.name !== undefined) {
      fields.push(`name = $${paramCount}`);
      values.push(data.name.trim());
      paramCount++;
    }
    if (data.amount !== undefined) {
      fields.push(`amount = $${paramCount}`);
      values.push(data.amount);
      paramCount++;
    }
    if (data.category !== undefined) {
      fields.push(`category = $${paramCount}`);
      values.push(data.category || null);
      paramCount++;
    }
    if (data.due_day !== undefined) {
      fields.push(`due_day = $${paramCount}`);
      values.push(data.due_day);
      paramCount++;
    }

    if (fields.length === 0) {
      throw Object.assign(new Error("Yangilash uchun ma'lumot yo'q"), { statusCode: 400 });
    }

    values.push(id, ownerId);
    const result = await query(
      `UPDATE obligations SET ${fields.join(', ')}, updated_at = NOW()
       WHERE id = $${paramCount} AND owner_id = $${paramCount + 1} RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Majburiyat topilmadi'), { statusCode: 404 });
    }

    return this.serialize(result.rows[0]);
  }

  async toggleActive(ownerId: string, id: string) {
    const result = await query(
      `UPDATE obligations SET active = NOT active, updated_at = NOW()
       WHERE id = $1 AND owner_id = $2 RETURNING *`,
      [id, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Majburiyat topilmadi'), { statusCode: 404 });
    }

    return this.serialize(result.rows[0]);
  }

  async delete(ownerId: string, id: string) {
    const result = await query(
      'DELETE FROM obligations WHERE id = $1 AND owner_id = $2 RETURNING id',
      [id, ownerId]
    );
    if (result.rows.length === 0) {
      throw Object.assign(new Error('Majburiyat topilmadi'), { statusCode: 404 });
    }
  }

  async markPaid(ownerId: string, id: string) {
    const obligation = await query(
      'SELECT id, amount FROM obligations WHERE id = $1 AND owner_id = $2',
      [id, ownerId]
    );
    if (obligation.rows.length === 0) {
      throw Object.assign(new Error('Majburiyat topilmadi'), { statusCode: 404 });
    }

    const period = currentPeriod();
    await query(
      `INSERT INTO obligation_payments (owner_id, obligation_id, period, amount)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (obligation_id, period) DO NOTHING`,
      [ownerId, id, period, obligation.rows[0].amount]
    );

    return { paid: true, period };
  }

  async markUnpaid(ownerId: string, id: string) {
    const period = currentPeriod();
    await query(
      'DELETE FROM obligation_payments WHERE obligation_id = $1 AND owner_id = $2 AND period = $3',
      [id, ownerId, period]
    );
    return { paid: false, period };
  }

  private serialize(row: any) {
    return {
      id: row.id,
      name: row.name,
      amount: parseInt(row.amount, 10),
      category: row.category,
      due_day: row.due_day,
      active: row.active,
      created_at: row.created_at,
      paid_this_month: false,
      paid_amount_this_month: 0,
      paid_at: null,
    };
  }
}
