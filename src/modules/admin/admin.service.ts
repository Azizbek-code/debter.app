import { query } from '../../config/database';
import { decrypt, isEncrypted } from '../../utils/encryption';
import os from 'os';

export class AdminService {
  async getPlatformStats() {
    const [users, customers, transactions, aiUsage, debts, payments] = await Promise.all([
      query('SELECT COUNT(*) as total, COUNT(CASE WHEN created_at >= DATE_TRUNC(\'month\', NOW()) THEN 1 END) as this_month FROM profiles'),
      query('SELECT COUNT(*) FROM customers WHERE deleted_at IS NULL'),
      query('SELECT COUNT(*) as total, COUNT(CASE WHEN created_at >= CURRENT_DATE THEN 1 END) as today FROM transactions'),
      query('SELECT COUNT(*) FROM api_usage_tracker'),
      query("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'debt'"),
      query("SELECT COALESCE(SUM(amount), 0) as total FROM transactions WHERE type = 'payment'"),
    ]);

    const roleDistribution = await query(
      'SELECT role, COUNT(*) as count FROM profiles GROUP BY role'
    );

    return {
      total_users: parseInt(users.rows[0]?.total || '0'),
      new_users_this_month: parseInt(users.rows[0]?.this_month || '0'),
      total_customers: parseInt(customers.rows[0]?.count || '0'),
      total_transactions: parseInt(transactions.rows[0]?.total || '0'),
      today_transactions: parseInt(transactions.rows[0]?.today || '0'),
      total_ai_calls: parseInt(aiUsage.rows[0]?.count || '0'),
      total_debt: parseFloat(debts.rows[0].total),
      total_payments: parseFloat(payments.rows[0].total),
      role_distribution: roleDistribution.rows,
    };
  }

  async getDailyStats(days: number = 30) {
    const safeDays = Math.max(1, Math.min(Math.floor(days), 365));
    const result = await query(
      `SELECT DATE(created_at) as date,
        COUNT(*) as transactions,
        SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END) as debts,
        SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END) as payments
       FROM transactions
       WHERE created_at >= NOW() - make_interval(days => $1)
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [safeDays]
    );
    return result.rows;
  }

  async getRecentActivity(limit: number = 20) {
    const result = await query(
      `SELECT t.id, t.amount, t.type, t.created_at, t.source,
        c.name as customer_name,
        p.full_name as owner_name, p.email as owner_email
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       JOIN profiles p ON p.id = t.owner_id
       ORDER BY t.created_at DESC LIMIT $1`,
      [limit]
    );
    return result.rows;
  }

  async getUsers(filters: { search?: string; role?: string; page?: number; limit?: number }) {
    const { search, role, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [];
    let paramCount = 1;
    let where = 'WHERE 1=1';

    if (search) {
      where += ` AND (full_name ILIKE $${paramCount} OR email ILIKE $${paramCount})`;
      params.push(`%${search}%`);
      paramCount++;
    }

    if (role) {
      where += ` AND role = $${paramCount}`;
      params.push(role);
      paramCount++;
    }

    params.push(limit, offset);
    const result = await query(
      `SELECT id, email, full_name, phone, role, language, business_name, is_active, created_at
       FROM profiles ${where}
       ORDER BY created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`,
      params
    );

    const countResult = await query(
      `SELECT COUNT(*) FROM profiles ${where}`,
      params.slice(0, -2)
    );

    return {
      users: result.rows,
      total: parseInt(countResult.rows[0]?.count || '0'),
      page,
      limit,
    };
  }

  async getUserDetail(userId: string) {
    const user = await query(
      `SELECT id, email, full_name, phone, role, language, business_name, is_active, created_at, updated_at
       FROM profiles WHERE id = $1`,
      [userId]
    );

    if (user.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    const [customers, stats] = await Promise.all([
      query(
        'SELECT id, name, phone, created_at FROM customers WHERE owner_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 10',
        [userId]
      ),
      query(
        `SELECT
          COUNT(*) as total_transactions,
          COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
          COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid
         FROM transactions WHERE owner_id = $1`,
        [userId]
      ),
    ]);

    return {
      ...user.rows[0],
      customers: customers.rows,
      stats: stats.rows[0],
    };
  }

  async updateUserRole(userId: string, role: string) {
    const result = await query(
      'UPDATE profiles SET role = $1 WHERE id = $2 RETURNING id, email, full_name, role',
      [role, userId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async blockUser(userId: string) {
    const result = await query(
      'UPDATE profiles SET is_active = false, refresh_token = NULL WHERE id = $1 RETURNING id, email, is_active',
      [userId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async unblockUser(userId: string) {
    const result = await query(
      'UPDATE profiles SET is_active = true WHERE id = $1 RETURNING id, email, is_active',
      [userId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async changeUserPlan(userId: string, planName: string, billingPeriod: 'monthly' | 'yearly', amount?: number) {
    const userResult = await query('SELECT id FROM profiles WHERE id = $1', [userId]);
    if (userResult.rows.length === 0) {
      throw Object.assign(new Error('Foydalanuvchi topilmadi'), { statusCode: 404 });
    }

    const planResult = await query(
      'SELECT * FROM subscription_plans WHERE name = $1 AND is_active = true',
      [planName]
    );
    if (planResult.rows.length === 0) {
      throw Object.assign(new Error('Tarif topilmadi'), { statusCode: 404 });
    }

    const plan = planResult.rows[0];

    await query(
      `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW()
       WHERE user_id = $1 AND status = 'active'`,
      [userId]
    );

    const periodEnd = new Date();
    if (billingPeriod === 'monthly') {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    } else {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    }

    const subResult = await query(
      `INSERT INTO subscriptions (user_id, plan_id, billing_period, current_period_end)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [userId, plan.id, billingPeriod, periodEnd]
    );

    const paymentAmount = amount ?? (billingPeriod === 'monthly'
      ? parseFloat(plan.price_monthly) || 0
      : parseFloat(plan.price_yearly) || parseFloat(plan.price_monthly) * 12 || 0);

    await query(
      `INSERT INTO payments (user_id, subscription_id, amount, provider, status, paid_at)
       VALUES ($1, $2, $3, 'manual', 'completed', NOW())`,
      [userId, subResult.rows[0].id, Math.round(paymentAmount)]
    );

    return {
      subscription: subResult.rows[0],
      plan: { name: plan.name, display_name: plan.display_name },
      payment_amount: Math.round(paymentAmount),
    };
  }

  private decryptAdminCustomerRow(row: any): any {
    if (!row) return row;
    const result = { ...row };
    if (isEncrypted(row.phone_encrypted)) {
      result.phone = decrypt(row.phone_encrypted, row.owner_id);
    }
    if (isEncrypted(row.email_encrypted)) {
      result.email = decrypt(row.email_encrypted, row.owner_id);
    }
    delete result.phone_encrypted;
    delete result.email_encrypted;
    delete result.owner_id;
    return result;
  }

  async getAllCustomers(filters: { search?: string; page?: number; limit?: number }) {
    const { search, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [];
    let paramCount = 1;
    let where = 'WHERE c.deleted_at IS NULL';

    if (search) {
      where += ` AND (c.name ILIKE $${paramCount} OR c.phone ILIKE $${paramCount})`;
      params.push(`%${search}%`);
      paramCount++;
    }

    params.push(limit, offset);
    const result = await query(
      `SELECT c.id, c.name, c.phone, c.phone_encrypted, c.email, c.email_encrypted, c.owner_id, c.created_at,
        p.full_name as owner_name, p.email as owner_email
       FROM customers c
       JOIN profiles p ON p.id = c.owner_id
       ${where}
       ORDER BY c.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`,
      params
    );

    const countResult = await query(
      `SELECT COUNT(*) FROM customers c ${where}`,
      params.slice(0, -2)
    );

    return {
      customers: result.rows.map(row => this.decryptAdminCustomerRow(row)),
      total: parseInt(countResult.rows[0]?.count || '0'),
      page,
      limit,
    };
  }

  async getAllTransactions(filters: { type?: string; page?: number; limit?: number }) {
    const { type, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [];
    let paramCount = 1;
    let where = 'WHERE 1=1';

    if (type && type !== 'all') {
      where += ` AND t.type = $${paramCount}`;
      params.push(type);
      paramCount++;
    }

    params.push(limit, offset);
    const result = await query(
      `SELECT t.id, t.amount, t.type, t.description, t.source, t.created_at,
        c.name as customer_name,
        p.full_name as owner_name, p.email as owner_email
       FROM transactions t
       JOIN customers c ON c.id = t.customer_id
       JOIN profiles p ON p.id = t.owner_id
       ${where}
       ORDER BY t.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`,
      params
    );

    const countResult = await query(
      `SELECT COUNT(*) FROM transactions t ${where}`,
      params.slice(0, -2)
    );

    return {
      transactions: result.rows,
      total: parseInt(countResult.rows[0]?.count || '0'),
      page,
      limit,
    };
  }

  async deleteTransaction(transactionId: string) {
    const result = await query(
      'DELETE FROM transactions WHERE id = $1 RETURNING id',
      [transactionId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Tranzaksiya topilmadi'), { statusCode: 404 });
    }
  }

  async getAIUsageStats(filters: { service?: string; page?: number; limit?: number }) {
    const { service, page = 1, limit = 20 } = filters;

    // Summary by service
    const summary = await query(
      `SELECT service, COUNT(*) as total,
        COUNT(CASE WHEN usage_date = CURRENT_DATE THEN 1 END) as today
       FROM api_usage_tracker
       GROUP BY service`
    );

    // Top users
    const topUsers = await query(
      `SELECT p.full_name, p.email, COUNT(*) as usage_count
       FROM api_usage_tracker a
       JOIN profiles p ON p.id = a.owner_id
       GROUP BY p.id, p.full_name, p.email
       ORDER BY usage_count DESC LIMIT 10`
    );

    // Daily breakdown
    const daily = await query(
      `SELECT usage_date, service, COUNT(*) as count
       FROM api_usage_tracker
       WHERE usage_date >= CURRENT_DATE - INTERVAL '30 days'
       GROUP BY usage_date, service
       ORDER BY usage_date DESC`
    );

    return { summary: summary.rows, top_users: topUsers.rows, daily: daily.rows };
  }

  async getScanLogs(page: number = 1, limit: number = 20) {
    const offset = (page - 1) * limit;

    const result = await query(
      `SELECT s.*, p.full_name as user_name, p.email as user_email
       FROM ai_scan_logs s
       JOIN profiles p ON p.id = s.user_id
       ORDER BY s.scanned_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    const countResult = await query('SELECT COUNT(*) FROM ai_scan_logs');

    return {
      logs: result.rows,
      total: parseInt(countResult.rows[0]?.count || '0'),
      page,
      limit,
    };
  }

  async getSubscriptionStats() {
    const [planDist, revenue, recentPayments, activeCount] = await Promise.all([
      query(
        `SELECT sp.display_name as plan_name, sp.name as plan_key, COUNT(s.id) as count
         FROM subscription_plans sp
         LEFT JOIN subscriptions s ON s.plan_id = sp.id AND s.status = 'active'
         WHERE sp.is_active = true
         GROUP BY sp.id, sp.display_name, sp.name
         ORDER BY sp.sort_order`
      ),
      query(
        `SELECT
          COALESCE(SUM(CASE WHEN paid_at >= DATE_TRUNC('month', NOW()) THEN amount ELSE 0 END), 0) as this_month,
          COALESCE(SUM(CASE WHEN paid_at >= DATE_TRUNC('month', NOW()) - INTERVAL '1 month'
            AND paid_at < DATE_TRUNC('month', NOW()) THEN amount ELSE 0 END), 0) as last_month,
          COALESCE(SUM(amount), 0) as total
         FROM payments WHERE status = 'completed'`
      ),
      query(
        `SELECT p.*, pr.full_name as user_name, pr.email as user_email, sp.display_name as plan_name
         FROM payments p
         JOIN profiles pr ON pr.id = p.user_id
         LEFT JOIN subscriptions s ON s.id = p.subscription_id
         LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
         WHERE p.status = 'completed'
         ORDER BY p.paid_at DESC LIMIT 20`
      ),
      query(`SELECT COUNT(*) FROM subscriptions WHERE status = 'active'`),
    ]);

    return {
      plan_distribution: planDist.rows,
      revenue: revenue.rows[0],
      active_subscriptions: parseInt(activeCount.rows[0]?.count || '0'),
      recent_payments: recentPayments.rows,
    };
  }

  async getDebtorPortalStats() {
    const [tokenStats, requestStats, disputeStats, recentRequests, recentDisputes] = await Promise.all([
      query(
        `SELECT
          COUNT(*) as total_tokens,
          COUNT(CASE WHEN is_active = true THEN 1 END) as active_tokens,
          COUNT(CASE WHEN last_accessed_at IS NOT NULL THEN 1 END) as used_tokens
         FROM debtor_access_tokens`
      ),
      query(
        `SELECT
          COUNT(*) as total,
          COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
          COUNT(CASE WHEN status = 'approved' THEN 1 END) as approved,
          COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected
         FROM debtor_payment_requests`
      ),
      query(
        `SELECT
          COUNT(*) as total,
          COUNT(CASE WHEN status = 'open' THEN 1 END) as open,
          COUNT(CASE WHEN status = 'resolved' THEN 1 END) as resolved,
          COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected
         FROM debtor_disputes`
      ),
      query(
        `SELECT dpr.*, c.name as customer_name, p.full_name as owner_name
         FROM debtor_payment_requests dpr
         JOIN customers c ON c.id = dpr.customer_id
         JOIN profiles p ON p.id = dpr.owner_id
         ORDER BY dpr.created_at DESC LIMIT 10`
      ),
      query(
        `SELECT dd.*, c.name as customer_name, p.full_name as owner_name
         FROM debtor_disputes dd
         JOIN customers c ON c.id = dd.customer_id
         JOIN profiles p ON p.id = dd.owner_id
         ORDER BY dd.created_at DESC LIMIT 10`
      ),
    ]);

    return {
      tokens: tokenStats.rows[0],
      payment_requests: requestStats.rows[0],
      disputes: disputeStats.rows[0],
      recent_payment_requests: recentRequests.rows,
      recent_disputes: recentDisputes.rows,
    };
  }

  async getAllPayments(filters: { status?: string; provider?: string; page?: number; limit?: number }) {
    const { status, provider, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [];
    let paramCount = 1;
    let where = 'WHERE 1=1';

    if (status) {
      where += ` AND p.status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    if (provider) {
      where += ` AND p.provider = $${paramCount}`;
      params.push(provider);
      paramCount++;
    }

    params.push(limit, offset);
    const result = await query(
      `SELECT p.*, pr.full_name as user_name, pr.email as user_email,
        sp.display_name as plan_name
       FROM payments p
       JOIN profiles pr ON pr.id = p.user_id
       LEFT JOIN subscriptions s ON s.id = p.subscription_id
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       ${where}
       ORDER BY p.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`,
      params
    );

    const countResult = await query(
      `SELECT COUNT(*) FROM payments p ${where}`,
      params.slice(0, -2)
    );

    return {
      payments: result.rows,
      total: parseInt(countResult.rows[0]?.count || '0'),
      page,
      limit,
    };
  }

  async getInstallmentStats() {
    const result = await query(
      `SELECT
        COUNT(*) as total_contracts,
        COUNT(*) FILTER (WHERE status = 'active') as active_contracts,
        COUNT(*) FILTER (WHERE status = 'completed') as completed_contracts,
        COUNT(*) FILTER (WHERE status = 'overdue') as overdue_contracts,
        COALESCE(SUM(total_price), 0) as total_value,
        COALESCE(SUM(
          (SELECT COALESCE(SUM(paid_amount), 0) FROM installment_payments ip WHERE ip.contract_id = ic.id)
        ), 0) as total_collected,
        COUNT(*) FILTER (WHERE type = 'nasiya') as nasiya_count,
        COUNT(*) FILTER (WHERE type = 'murobaha') as murobaha_count
       FROM installment_contracts ic`
    );
    return result.rows[0];
  }

  async getAllInstallments(filters: { status?: string; type?: string; page?: number; limit?: number }) {
    const { status, type, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [];
    let paramCount = 1;
    let where = 'WHERE 1=1';

    if (status) {
      where += ` AND ic.status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    if (type) {
      where += ` AND ic.type = $${paramCount}`;
      params.push(type);
      paramCount++;
    }

    params.push(limit, offset);
    const result = await query(
      `SELECT ic.*, c.name as customer_name,
        p.full_name as owner_name, p.email as owner_email,
        (SELECT COUNT(*) FROM installment_payments ip WHERE ip.contract_id = ic.id AND ip.status = 'paid') as paid_count,
        (SELECT COALESCE(SUM(ip.paid_amount), 0) FROM installment_payments ip WHERE ip.contract_id = ic.id) as total_paid
       FROM installment_contracts ic
       JOIN customers c ON c.id = ic.customer_id
       JOIN profiles p ON p.id = ic.owner_id
       ${where}
       ORDER BY ic.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`,
      params
    );

    const countResult = await query(
      `SELECT COUNT(*) FROM installment_contracts ic ${where}`,
      params.slice(0, -2)
    );

    return {
      contracts: result.rows,
      total: parseInt(countResult.rows[0]?.count || '0'),
      page,
      limit,
    };
  }

  async getPlatformInsights() {
    const customers = await query(
      `SELECT c.id, c.name, c.phone, c.owner_id,
        COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid,
        MAX(CASE WHEN t.type = 'payment' THEN t.created_at END) as last_payment_date,
        MIN(t.created_at) as first_tx_date,
        COUNT(t.id) as tx_count
       FROM customers c
       LEFT JOIN transactions t ON t.customer_id = c.id
       WHERE c.deleted_at IS NULL
       GROUP BY c.id, c.name, c.phone, c.owner_id
       HAVING COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) > 0
       ORDER BY COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) -
                COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) DESC
       LIMIT 100`
    );

    const insights = customers.rows.map((c: any) => {
      const totalDebt = parseFloat(c.total_debt);
      const totalPaid = parseFloat(c.total_paid);
      const balance = totalDebt - totalPaid;
      const repaymentRatio = totalDebt > 0 ? (totalPaid / totalDebt) * 100 : 0;

      const daysSinceLastPayment = c.last_payment_date
        ? Math.floor((Date.now() - new Date(c.last_payment_date).getTime()) / (1000 * 60 * 60 * 24))
        : null;

      let riskLevel: string;
      let repaymentProbability: number;

      if (repaymentRatio >= 80) {
        riskLevel = 'low';
        repaymentProbability = Math.min(95, repaymentRatio);
      } else if (repaymentRatio >= 50) {
        riskLevel = 'medium';
        repaymentProbability = repaymentRatio + 10;
      } else if (repaymentRatio >= 20) {
        riskLevel = 'high';
        repaymentProbability = repaymentRatio + 5;
      } else {
        riskLevel = 'critical';
        repaymentProbability = Math.max(5, repaymentRatio);
      }

      if (daysSinceLastPayment !== null && daysSinceLastPayment > 60) {
        repaymentProbability = Math.max(5, repaymentProbability - 20);
        if (riskLevel === 'low') riskLevel = 'medium';
        else if (riskLevel === 'medium') riskLevel = 'high';
        else if (riskLevel === 'high') riskLevel = 'critical';
      }

      return {
        customer_id: c.id,
        customer_name: c.name,
        phone: c.phone,
        total_debt: totalDebt,
        total_paid: totalPaid,
        balance,
        risk_level: riskLevel,
        repayment_probability: Math.round(repaymentProbability * 100) / 100,
        days_since_last_payment: daysSinceLastPayment,
        avg_repayment_days: null,
      };
    });

    const summary = {
      critical: insights.filter((i: any) => i.risk_level === 'critical').length,
      high: insights.filter((i: any) => i.risk_level === 'high').length,
      medium: insights.filter((i: any) => i.risk_level === 'medium').length,
      low: insights.filter((i: any) => i.risk_level === 'low').length,
    };

    return {
      summary,
      total_outstanding: insights.reduce((sum: number, i: any) => sum + i.balance, 0),
      customers: insights,
    };
  }

  async getReputationStats() {
    const [consentStats, scoreStats, topScores] = await Promise.all([
      query(
        `SELECT
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE consent_given = true) as consented,
          COUNT(*) FILTER (WHERE consent_given = false) as revoked
         FROM reputation_consents`
      ),
      query(
        `SELECT
          COUNT(*) as total_scored,
          COUNT(*) FILTER (WHERE score IS NOT NULL) as with_score,
          ROUND(AVG(score)::numeric, 1) as avg_score,
          COUNT(*) FILTER (WHERE shops_count >= 2) as cross_shop
         FROM reputation_scores`
      ),
      query(
        `SELECT telegram_id, score, shops_count, last_calculated_at
         FROM reputation_scores
         WHERE score IS NOT NULL AND shops_count >= 2
         ORDER BY score DESC LIMIT 10`
      ),
    ]);

    return {
      consents: consentStats.rows[0],
      scores: scoreStats.rows[0],
      top_scores: topScores.rows,
    };
  }

  async getSystemHealth() {
    const uptime = process.uptime();
    const memUsage = process.memoryUsage();

    let dbStatus = 'connected';
    try {
      await query('SELECT 1');
    } catch {
      dbStatus = 'disconnected';
    }

    return {
      uptime_seconds: Math.floor(uptime),
      memory: {
        rss_mb: Math.round(memUsage.rss / 1024 / 1024),
        heap_used_mb: Math.round(memUsage.heapUsed / 1024 / 1024),
        heap_total_mb: Math.round(memUsage.heapTotal / 1024 / 1024),
      },
      database: dbStatus,
      os: {
        platform: os.platform(),
        load_avg: os.loadavg(),
        free_memory_mb: Math.round(os.freemem() / 1024 / 1024),
        total_memory_mb: Math.round(os.totalmem() / 1024 / 1024),
      },
    };
  }
}
