import { query } from '../../config/database';

export class DashboardService {
  private async getTodayPaid(ownerId: string) {
    const result = await query(
      `SELECT COALESCE(SUM(amount), 0) as today_paid
       FROM transactions
       WHERE owner_id = $1 AND type = 'payment' AND DATE(created_at) = CURRENT_DATE`,
      [ownerId]
    );
    return parseFloat(result.rows[0].today_paid);
  }

  private async getOverdueDebt(ownerId: string) {
    const result = await query(
      `SELECT COALESCE(SUM(amount - paid), 0) as overdue_debt FROM (
         SELECT t.amount,
           (SELECT COALESCE(SUM(p.amount), 0) FROM transactions p
            WHERE p.customer_id = t.customer_id AND p.owner_id = t.owner_id
              AND p.type = 'payment' AND p.created_at >= t.created_at) as paid
         FROM transactions t
         WHERE t.owner_id = $1 AND t.type = 'debt'
           AND t.due_date IS NOT NULL AND t.due_date < CURRENT_DATE
       ) sub WHERE paid < amount`,
      [ownerId]
    );
    return parseFloat(result.rows[0].overdue_debt);
  }

  async getTmaDashboard(ownerId: string) {
    const stats = await query(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid
       FROM transactions WHERE owner_id = $1`,
      [ownerId]
    );

    const customerCount = await query(
      'SELECT COUNT(*) FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
      [ownerId]
    );

    const todayTx = await query(
      `SELECT COUNT(*) FROM transactions
       WHERE owner_id = $1 AND DATE(created_at) = CURRENT_DATE`,
      [ownerId]
    );

    const [todayPaid, overdueDebt] = await Promise.all([
      this.getTodayPaid(ownerId),
      this.getOverdueDebt(ownerId),
    ]);

    return {
      total_debt: parseFloat(stats.rows[0].total_debt),
      total_paid: parseFloat(stats.rows[0].total_paid),
      outstanding_debt: parseFloat(stats.rows[0].total_debt) - parseFloat(stats.rows[0].total_paid),
      overdue_debt: overdueDebt,
      today_paid: todayPaid,
      customer_count: parseInt(customerCount.rows[0].count),
      today_transactions: parseInt(todayTx.rows[0].count),
    };
  }

  async getStats(ownerId: string) {
    const stats = await query(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid
       FROM transactions WHERE owner_id = $1`,
      [ownerId]
    );

    const customerCount = await query(
      'SELECT COUNT(*) FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
      [ownerId]
    );

    const pendingReminders = await query(
      "SELECT COUNT(*) FROM reminders WHERE owner_id = $1 AND status = 'pending'",
      [ownerId]
    );

    const [todayPaid, overdueDebt] = await Promise.all([
      this.getTodayPaid(ownerId),
      this.getOverdueDebt(ownerId),
    ]);

    const { total_debt, total_paid } = stats.rows[0];

    return {
      total_revenue: parseFloat(total_paid),
      outstanding_debt: parseFloat(total_debt) - parseFloat(total_paid),
      overdue_debt: overdueDebt,
      today_paid: todayPaid,
      customer_count: parseInt(customerCount.rows[0].count),
      pending_reminders: parseInt(pendingReminders.rows[0].count),
    };
  }

  async getDailyPayments(ownerId: string, days: number = 30) {
    const safeDays = Math.max(1, Math.min(Math.floor(days), 365));
    const result = await query(
      `SELECT DATE(created_at) as date,
        SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END) as payments,
        SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END) as debts
       FROM transactions
       WHERE owner_id = $1 AND created_at >= NOW() - make_interval(days => $2)
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [ownerId, safeDays]
    );
    return result.rows;
  }

  async getRecentActivity(ownerId: string, limit: number = 10) {
    const result = await query(
      `SELECT t.id, t.amount, t.type, t.description, t.created_at, t.source,
        COALESCE(c.name, 'Noma''lum') as customer_name
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.owner_id = $1
       ORDER BY t.created_at DESC LIMIT $2`,
      [ownerId, limit]
    );
    return result.rows;
  }
}
