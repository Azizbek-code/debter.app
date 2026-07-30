import { query } from '../../config/database';

export class RemindersService {
  async list(ownerId: string, filters: { status?: string; customer_id?: string; page?: number; limit?: number }) {
    const { status, customer_id, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [ownerId];
    let paramCount = 2;

    let sql = `
      SELECT r.*, c.name as customer_name, c.phone as customer_phone,
        t.amount as debt_amount
      FROM reminders r
      JOIN customers c ON c.id = r.customer_id
      LEFT JOIN transactions t ON t.id = r.debt_id
      WHERE r.owner_id = $1
    `;

    if (status && status !== 'all') {
      sql += ` AND r.status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    if (customer_id) {
      sql += ` AND r.customer_id = $${paramCount}`;
      params.push(customer_id);
      paramCount++;
    }

    sql += ` ORDER BY r.scheduled_time DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await query(sql, params);

    const countParams: any[] = [ownerId];
    let countSql = 'SELECT COUNT(*) FROM reminders WHERE owner_id = $1';
    if (status && status !== 'all') {
      countSql += ' AND status = $2';
      countParams.push(status);
    }
    const countResult = await query(countSql, countParams);

    return {
      reminders: result.rows,
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
    };
  }

  async create(ownerId: string, data: {
    debt_id?: string;
    customer_id: string;
    channel: string;
    message: string;
    scheduled_time: string;
  }) {
    // Verify customer belongs to owner
    const customerCheck = await query(
      'SELECT id FROM customers WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL',
      [data.customer_id, ownerId]
    );

    if (customerCheck.rows.length === 0) {
      throw Object.assign(new Error('Mijoz topilmadi'), { statusCode: 404 });
    }

    const result = await query(
      `INSERT INTO reminders (owner_id, debt_id, customer_id, channel, message, scheduled_time)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [ownerId, data.debt_id || null, data.customer_id, data.channel, data.message, data.scheduled_time]
    );

    return result.rows[0];
  }

  async send(ownerId: string, reminderId: string) {
    const result = await query(
      `UPDATE reminders SET status = 'sent', sent_at = NOW()
       WHERE id = $1 AND owner_id = $2 AND status = 'pending'
       RETURNING *`,
      [reminderId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Eslatma topilmadi yoki allaqachon yuborilgan'), { statusCode: 404 });
    }

    // TODO: Integrate actual WhatsApp/Telegram/SMS sending here
    return result.rows[0];
  }

  async cancel(ownerId: string, reminderId: string) {
    const result = await query(
      `UPDATE reminders SET status = 'cancelled'
       WHERE id = $1 AND owner_id = $2 AND status = 'pending'
       RETURNING *`,
      [reminderId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Eslatma topilmadi yoki bekor qilib bo\'lmaydi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async delete(ownerId: string, reminderId: string) {
    const result = await query(
      'DELETE FROM reminders WHERE id = $1 AND owner_id = $2 RETURNING id',
      [reminderId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Eslatma topilmadi'), { statusCode: 404 });
    }
  }
}
