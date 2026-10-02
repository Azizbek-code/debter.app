import { query } from '../../config/database';
import { fifoPaidDebtsCte, fifoPaidForDebt } from '../../utils/debtBalance';

export class DashboardService {
  private async getOwnerCashflow(ownerId: string) {
    const result = await query(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS cash_income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS cash_expenses
       FROM owner_cash_entries
       WHERE owner_id = $1`,
      [ownerId]
    );
    const cash_income = Number(result.rows[0]?.cash_income || 0);
    const cash_expenses = Number(result.rows[0]?.cash_expenses || 0);
    return { cash_income, cash_expenses, cash_balance: cash_income - cash_expenses };
  }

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
      `${fifoPaidDebtsCte()}
       SELECT COALESCE(SUM(d.amount - ${fifoPaidForDebt()}), 0) as overdue_debt
       FROM _debt d
       LEFT JOIN _cust_paid cp ON cp.customer_id = d.customer_id
       WHERE d.due_date IS NOT NULL AND d.due_date < CURRENT_DATE
         AND ${fifoPaidForDebt()} < d.amount`,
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

      const monthTotal = parseFloat(total.rows[0].total);
      const monthPaid = parseFloat(paid.rows[0].paid);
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

    const total_debt = Math.round(Number(stats.rows?.[0]?.total_debt ?? 0));
    const total_paid = Math.round(Number(stats.rows?.[0]?.total_paid ?? 0));

    return {
      total_debt,
      total_paid,
      outstanding: Math.round(total_debt - total_paid),
      customer_count: Number(customers.rows?.[0]?.count ?? 0),
    };
  }

  async getTmaDashboard(ownerId: string) {
    const todayTx = await query(
      `SELECT COUNT(*) FROM transactions
       WHERE owner_id = $1 AND created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + INTERVAL '1 day'`,
      [ownerId]
    );

    const [summary, todayPaid, overdueDebt, obligationMonth, ownerCashflow] = await Promise.all([
      this.getFinancialSummary(ownerId),
      this.getTodayPaid(ownerId),
      this.getOverdueDebt(ownerId),
      this.getObligationMonth(ownerId),
      this.getOwnerCashflow(ownerId),
    ]);

    return {
      total_debt: summary.total_debt,
      total_paid: summary.total_paid,
      outstanding_debt: summary.outstanding,
      overdue_debt: overdueDebt,
      today_paid: todayPaid,
      customer_count: summary.customer_count,
      today_transactions: Number(todayTx.rows?.[0]?.count ?? 0),
      ...ownerCashflow,
      ...obligationMonth,
    };
  }

  async getStats(ownerId: string) {
    const [summary, todayPaid, overdueDebt, ownerCashflow] = await Promise.all([
      this.getFinancialSummary(ownerId),
      this.getTodayPaid(ownerId),
      this.getOverdueDebt(ownerId),
      this.getOwnerCashflow(ownerId),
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
      ...ownerCashflow,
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

  async getTopDebtors(ownerId: string, limit: number = 5) {
    const result = await query(
      `${fifoPaidDebtsCte()}
       SELECT c.id, c.name, c.phone,
              SUM(d.amount) as total_debt,
              COALESCE(SUM(${fifoPaidForDebt()}), 0) as paid,
              SUM(d.amount) - COALESCE(SUM(${fifoPaidForDebt()}), 0) as outstanding
       FROM _debt d
       JOIN customers c ON c.id = d.customer_id AND c.deleted_at IS NULL
      LEFT JOIN _cust_paid cp ON cp.customer_id = d.customer_id
       WHERE d.owner_id = $1
       GROUP BY c.id, c.name, c.phone
       HAVING SUM(d.amount) - COALESCE(SUM(${fifoPaidForDebt()}), 0) > 0
       ORDER BY outstanding DESC
       LIMIT $2`,
      [ownerId, limit]
    );
    return result.rows.map((r: any) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      total_debt: Math.round(parseFloat(r.total_debt)),
      paid: Math.round(parseFloat(r.paid)),
      outstanding: Math.round(parseFloat(r.outstanding)),
    }));
  }
}
