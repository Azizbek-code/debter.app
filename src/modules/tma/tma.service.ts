import { query } from '../../config/database';

export class TmaService {
  async initSession(userId: string): Promise<{
    profile: any;
    stats: {
      total_debts: number;
      total_payments: number;
      active_customers: number;
      pending_reminders: number;
    };
  }> {
    // Get user profile
    const profileResult = await query(
      `SELECT id, email, full_name, phone, role, language, business_name,
              telegram_id, currency, theme, created_at
       FROM profiles WHERE id = $1`,
      [userId]
    );

    if (profileResult.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    const profile = profileResult.rows[0];

    // Get quick stats
    const statsResult = await query(
      `SELECT
        COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debts,
        COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_payments,
        COUNT(DISTINCT c.id) FILTER (WHERE c.deleted_at IS NULL) as active_customers,
        (SELECT COUNT(*) FROM reminders WHERE owner_id = $1 AND status = 'pending') as pending_reminders
       FROM transactions t
       LEFT JOIN customers c ON c.owner_id = $1 AND c.deleted_at IS NULL
       WHERE t.owner_id = $1`,
      [userId]
    );

    const stats = statsResult.rows[0];

    return {
      profile,
      stats: {
        total_debts: parseFloat(stats.total_debts) || 0,
        total_payments: parseFloat(stats.total_payments) || 0,
        active_customers: parseInt(stats.active_customers) || 0,
        pending_reminders: parseInt(stats.pending_reminders) || 0,
      },
    };
  }

  async syncOfflineData(
    ownerId: string,
    transactions: Array<{
      client_id: string;
      action: string;
      payload: any;
    }>
  ): Promise<{ synced: number; duplicates: number; errors: string[] }> {
    let synced = 0;
    let duplicates = 0;
    const errors: string[] = [];

    for (const tx of transactions) {
      try {
        const result = await query(
          `INSERT INTO offline_sync_queue (owner_id, client_id, action, payload)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (owner_id, client_id) DO NOTHING
           RETURNING id`,
          [ownerId, tx.client_id, tx.action, JSON.stringify(tx.payload)]
        );

        if (result.rows.length > 0) {
          synced++;
          // Process the action
          await this.processOfflineAction(ownerId, tx.action, tx.payload);
        } else {
          duplicates++;
        }
      } catch (error: any) {
        errors.push(`${tx.client_id}: ${error.message}`);
      }
    }

    return { synced, duplicates, errors };
  }

  private async processOfflineAction(ownerId: string, action: string, payload: any): Promise<void> {
    switch (action) {
      case 'create_debt':
        await query(
          `INSERT INTO transactions (owner_id, customer_id, amount, type, description, due_date)
           VALUES ($1, $2, $3, 'debt', $4, $5)`,
          [ownerId, payload.customer_id, payload.amount, payload.description || null, payload.due_date || null]
        );
        break;

      case 'create_payment':
        await query(
          `INSERT INTO transactions (owner_id, customer_id, amount, type, description)
           VALUES ($1, $2, $3, 'payment', $4)`,
          [ownerId, payload.customer_id, payload.amount, payload.description || null]
        );
        break;

      case 'create_customer':
        await query(
          `INSERT INTO customers (owner_id, name, phone, notes)
           VALUES ($1, $2, $3, $4)`,
          [ownerId, payload.name, payload.phone || null, payload.notes || null]
        );
        break;

      default:
        throw new Error(`Noma'lum action: ${action}`);
    }
  }
}
