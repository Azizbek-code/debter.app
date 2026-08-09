import { query } from '../../config/database';

export class DashboardService {
  private async getTodayPaid(ownerId: string) {
    const result = await query(
      `SELECT COALESCE(SUM(amount), 0) as today_paid
       FROM transactions
       WHERE owner_id = $1 AND type = 'payment'
         AND created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + INTERVAL '1 day'`,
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

  private async getObligationMonth(ownerId: string) {
    try {
      const period = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tashkent',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date());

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
        obligation_month_total: monthTotal,
        obligation_month_paid: monthPaid,
        obligation_month_remaining: Math.max(0, monthTotal - monthPaid),
      };
    } catch {
      return {
        obligation_month_total: 0,
        obligation_month_paid: 0,
        obligation_month_remaining: 0,
      };
    }
  }

  /**
   * Single source of truth for the financial summary used by the TMA dashboard,
   * the Telegram bot and the AI chat report flow. Amounts are always computed
   * here in SQL — never by an LLM.
   */
  async getFinancialSummary(ownerId: string) {
    const stats = await query(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid
       FROM transactions WHERE owner_id = $1`,
      [ownerId]
    );

    const customers = await query(
      'SELECT COUNT(*) FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
      [ownerId]
    );

    const total_debt = Number(stats.rows?.[0]?.total_debt ?? 0);
    const total_paid = Number(stats.rows?.[0]?.total_paid ?? 0);

    return {
      total_debt,
      total_paid,
      outstanding: total_debt - total_paid,
      customer_count: Number(customers.rows?.[0]?.count ?? 0),
    };
  }

  async getTmaDashboard(ownerId: string) {
    const todayTx = await query(
      `SELECT COUNT(*) FROM transactions
       WHERE owner_id = $1 AND created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + INTERVAL '1 day'`,
      [ownerId]
    );

    const [summary, todayPaid, overdueDebt, obligationMonth] = await Promise.all([
      this.getFinancialSummary(ownerId),
      this.getTodayPaid(ownerId),
      this.getOverdueDebt(ownerId),
      this.getObligationMonth(ownerId),
    ]);

    return {
      total_debt: summary.total_debt,
      total_paid: summary.total_paid,
      outstanding_debt: summary.outstanding,
      overdue_debt: overdueDebt,
      today_paid: todayPaid,
      customer_count: summary.customer_count,
      today_transactions: Number(todayTx.rows?.[0]?.count ?? 0),
      ...obligationMonth,
    };
  }

  async getStats(ownerId: string) {
    const [summary, todayPaid, overdueDebt] = await Promise.all([
      this.getFinancialSummary(ownerId),
      this.getTodayPaid(ownerId),
      this.getOverdueDebt(ownerId),
    ]);

    const pendingReminders = await query(
      "SELECT COUNT(*) FROM reminders WHERE owner_id = $1 AND status = 'pending'",
      [ownerId]
    );

    return {
      total_revenue: summary.total_paid,
      outstanding_debt: summary.outstanding,
      overdue_debt: overdueDebt,
      today_paid: todayPaid,
      customer_count: summary.customer_count,
      pending_reminders: Number(pendingReminders.rows?.[0]?.count ?? 0),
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
