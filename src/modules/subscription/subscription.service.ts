import { pool } from '../../config/database';

export async function getAllPlans() {
  const { rows } = await pool.query(
    `SELECT * FROM subscription_plans WHERE is_active = true ORDER BY sort_order`
  );
  return rows;
}

export async function getUserSubscription(userId: string) {
  const { rows } = await pool.query(
    `SELECT s.*, sp.name as plan_name, sp.display_name, sp.max_customers,
            sp.max_transactions_monthly, sp.max_ai_calls_monthly, sp.features
     FROM subscriptions s
     JOIN subscription_plans sp ON sp.id = s.plan_id
     WHERE s.user_id = $1 AND s.status = 'active'
     ORDER BY s.created_at DESC LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

export async function getUserUsage(userId: string) {
  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);

  const { rows } = await pool.query(
    `SELECT * FROM usage_counters WHERE user_id = $1 AND period_start = $2`,
    [userId, periodStart.toISOString().split('T')[0]]
  );

  if (rows[0]) return rows[0];

  const { rows: newRows } = await pool.query(
    `INSERT INTO usage_counters (user_id, period_start) VALUES ($1, $2)
     ON CONFLICT (user_id, period_start) DO NOTHING
     RETURNING *`,
    [userId, periodStart.toISOString().split('T')[0]]
  );

  return newRows[0] || { customers_count: 0, transactions_count: 0, ai_calls_count: 0 };
}

export async function createSubscription(userId: string, planId: string, billingPeriod: 'monthly' | 'yearly') {
  const { rows: plans } = await pool.query(
    `SELECT * FROM subscription_plans WHERE id = $1 AND is_active = true`, [planId]
  );
  if (!plans[0]) throw new Error('Plan topilmadi');

  await pool.query(
    `UPDATE subscriptions SET status = 'cancelled' WHERE user_id = $1 AND status = 'active'`,
    [userId]
  );

  const periodEnd = new Date();
  if (billingPeriod === 'monthly') {
    periodEnd.setMonth(periodEnd.getMonth() + 1);
  } else {
    periodEnd.setFullYear(periodEnd.getFullYear() + 1);
  }

  const { rows } = await pool.query(
    `INSERT INTO subscriptions (user_id, plan_id, billing_period, current_period_end)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [userId, planId, billingPeriod, periodEnd]
  );

  return rows[0];
}

export async function cancelSubscription(userId: string) {
  const { rows } = await pool.query(
    `UPDATE subscriptions SET cancel_at_period_end = true
     WHERE user_id = $1 AND status = 'active' RETURNING *`,
    [userId]
  );
  return rows[0];
}

function trialInfo(trialEndsAt: Date | null): {
  active: boolean;
  ends_at: string | null;
  days_left: number;
} {
  if (!trialEndsAt) {
    return { active: false, ends_at: null, days_left: 0 };
  }
  const active = new Date(trialEndsAt).getTime() > Date.now();
  const daysLeft = active
    ? Math.max(1, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86400000))
    : 0;
  return { active, ends_at: trialEndsAt.toISOString(), days_left: daysLeft };
}

async function getTrialEndsAt(userId: string): Promise<Date | null> {
  const { rows } = await pool.query('SELECT trial_ends_at FROM profiles WHERE id = $1', [userId]);
  return rows[0]?.trial_ends_at ?? null;
}

async function getAllFeatures(): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT DISTINCT feat FROM subscription_plans sp,
       jsonb_array_elements_text(sp.features) AS feat
     WHERE sp.is_active = true`
  );
  return rows.map((r) => r.feat);
}

export async function getUserLimits(userId: string) {
  const subscription = await getUserSubscription(userId);
  const usage = await getUserUsage(userId);
  const trialEndsAt = await getTrialEndsAt(userId);
  const trial = trialInfo(trialEndsAt);

  const usageData = {
    customers_count: usage.customers_count,
    transactions_count: usage.transactions_count,
    ai_calls_count: usage.ai_calls_count,
    bonus_transactions: usage.bonus_transactions || 0,
  };

  // Paid subscription wins over trial.
  if (subscription) {
    return {
      plan: subscription.plan_name,
      limits: {
        max_customers: subscription.max_customers,
        max_transactions_monthly: subscription.max_transactions_monthly,
        max_ai_calls_monthly: subscription.max_ai_calls_monthly,
      },
      usage: usageData,
      features: subscription.features || [],
      trial,
      subscription: {
        id: subscription.id,
        status: subscription.status,
        billing_period: subscription.billing_period,
        current_period_end: subscription.current_period_end,
      },
    };
  }

  // Active 7-day trial → full access, everything unlocked.
  if (trial.active) {
    const features = await getAllFeatures();
    return {
      plan: 'trial',
      limits: {
        max_customers: -1,
        max_transactions_monthly: -1,
        max_ai_calls_monthly: -1,
      },
      usage: usageData,
      features,
      trial,
    };
  }

  const { rows: freePlan } = await pool.query(
    `SELECT max_customers, max_transactions_monthly, max_ai_calls_monthly, features FROM subscription_plans WHERE name = 'free' LIMIT 1`
  );
  const plan = freePlan[0] || { max_customers: 5, max_transactions_monthly: 50, max_ai_calls_monthly: 10, features: ['manual_entry', 'basic_reports'] };
  return {
    plan: 'free',
    limits: { max_customers: plan.max_customers, max_transactions_monthly: plan.max_transactions_monthly, max_ai_calls_monthly: plan.max_ai_calls_monthly },
    usage: usageData,
    features: plan.features || ['manual_entry', 'basic_reports'],
    trial,
  };
}

export async function incrementUsage(userId: string, field: 'customers_count' | 'transactions_count' | 'ai_calls_count') {
  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const dateStr = periodStart.toISOString().split('T')[0];

  const validFields = {
    customers_count: 'customers_count',
    transactions_count: 'transactions_count',
    ai_calls_count: 'ai_calls_count',
  } as const;
  const col = validFields[field];

  if (col === 'customers_count') {
    await pool.query(
      `INSERT INTO usage_counters (user_id, period_start, customers_count) VALUES ($1, $2, 1)
       ON CONFLICT (user_id, period_start) DO UPDATE SET customers_count = usage_counters.customers_count + 1`,
      [userId, dateStr]
    );
  } else if (col === 'transactions_count') {
    await pool.query(
      `INSERT INTO usage_counters (user_id, period_start, transactions_count) VALUES ($1, $2, 1)
       ON CONFLICT (user_id, period_start) DO UPDATE SET transactions_count = usage_counters.transactions_count + 1`,
      [userId, dateStr]
    );
  } else {
    await pool.query(
      `INSERT INTO usage_counters (user_id, period_start, ai_calls_count) VALUES ($1, $2, 1)
       ON CONFLICT (user_id, period_start) DO UPDATE SET ai_calls_count = usage_counters.ai_calls_count + 1`,
      [userId, dateStr]
    );
  }
}

export async function checkLimit(userId: string, field: 'customers_count' | 'transactions_count' | 'ai_calls_count'): Promise<boolean> {
  const limits = await getUserLimits(userId);

  const limitMap: Record<string, keyof typeof limits.limits> = {
    customers_count: 'max_customers',
    transactions_count: 'max_transactions_monthly',
    ai_calls_count: 'max_ai_calls_monthly',
  };

  const max = limits.limits[limitMap[field]] as number;
  if (max === -1) return true; // unlimited

  // Bonuses (retention gifts) extend the monthly transaction allowance.
  const bonus = field === 'transactions_count'
    ? (limits.usage.bonus_transactions as number) || 0
    : 0;

  const current = limits.usage[field as keyof typeof limits.usage] as number;
  return current < max + bonus;
}

export async function grantBonusTransactions(userId: string, amount: number) {
  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const dateStr = periodStart.toISOString().split('T')[0];

  await pool.query(
    `INSERT INTO usage_counters (user_id, period_start, bonus_transactions) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, period_start)
     DO UPDATE SET bonus_transactions = usage_counters.bonus_transactions + EXCLUDED.bonus_transactions`,
    [userId, dateStr, amount]
  );
}

export async function recordPayment(
  userId: string,
  subscriptionId: string,
  amount: number,
  provider: string,
  providerTransactionId?: string
) {
  const { rows } = await pool.query(
    `INSERT INTO payments (user_id, subscription_id, amount, provider, provider_transaction_id, status, paid_at)
     VALUES ($1, $2, $3, $4, $5, 'completed', NOW()) RETURNING *`,
    [userId, subscriptionId, amount, provider, providerTransactionId || null]
  );
  return rows[0];
}

export async function getPaymentHistory(userId: string, page: number = 1, limit: number = 20) {
  const offset = (page - 1) * limit;

  const [{ rows }, { rows: countRows }] = await Promise.all([
    pool.query(
      `SELECT p.*, sp.display_name as plan_name
       FROM payments p
       LEFT JOIN subscriptions s ON s.id = p.subscription_id
       LEFT JOIN subscription_plans sp ON sp.id = s.plan_id
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    ),
    pool.query(`SELECT COUNT(*) FROM payments WHERE user_id = $1`, [userId]),
  ]);

  return { payments: rows, total: parseInt(countRows[0].count) };
}
