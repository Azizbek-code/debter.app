import { query } from '../../config/database';
import { logger } from '../../utils/logger';

const MIN_SHOPS_FOR_REPUTATION = 2;
const CALCULATION_VERSION = 1;

export { MIN_SHOPS_FOR_REPUTATION };

export interface ReputationScore {
  available: boolean;
  reason?: 'no_consent' | 'insufficient_history' | 'no_data';
  score?: number | null;
  shops_count?: number;
  calculated_at?: string | null;
}

export class ReputationService {
  async giveConsent(telegramId: number): Promise<{ consent_given: boolean }> {
    const result = await query(
      `INSERT INTO reputation_consents (telegram_id, consent_given, consent_given_at)
       VALUES ($1, true, NOW())
       ON CONFLICT (telegram_id) DO UPDATE
         SET consent_given = true, consent_given_at = NOW(), consent_revoked_at = NULL
       RETURNING *`,
      [telegramId]
    );
    return { consent_given: result.rows[0].consent_given };
  }

  async revokeConsent(telegramId: number): Promise<{ consent_given: boolean }> {
    const result = await query(
      `INSERT INTO reputation_consents (telegram_id, consent_given, consent_revoked_at)
       VALUES ($1, false, NOW())
       ON CONFLICT (telegram_id) DO UPDATE
         SET consent_given = false, consent_revoked_at = NOW()
       RETURNING *`,
      [telegramId]
    );
    return { consent_given: result.rows[0].consent_given };
  }

  async getConsent(telegramId: number): Promise<boolean> {
    const result = await query(
      'SELECT consent_given FROM reputation_consents WHERE telegram_id = $1',
      [telegramId]
    );
    return result.rows[0]?.consent_given ?? false;
  }

  async getReputationScore(telegramId: number): Promise<ReputationScore> {
    const consent = await query(
      'SELECT consent_given FROM reputation_consents WHERE telegram_id = $1',
      [telegramId]
    );

    if (!consent.rows[0] || !consent.rows[0].consent_given) {
      return { available: false, reason: 'no_consent' };
    }

    const scoreRow = await query(
      'SELECT score, shops_count, last_calculated_at FROM reputation_scores WHERE telegram_id = $1',
      [telegramId]
    );

    if (!scoreRow.rows[0]) {
      return { available: false, reason: 'no_data' };
    }

    const { score, shops_count, last_calculated_at } = scoreRow.rows[0];

    if (shops_count < MIN_SHOPS_FOR_REPUTATION) {
      return { available: false, reason: 'insufficient_history' };
    }

    return {
      available: true,
      score: score !== null ? parseFloat(score) : null,
      shops_count,
      calculated_at: last_calculated_at,
    };
  }

  async getReputationByToken(token: string): Promise<ReputationScore> {
    const tokenData = await query(
      `SELECT dat.customer_id, dtl.telegram_id
       FROM debtor_access_tokens dat
       JOIN debtor_telegram_links dtl ON dtl.customer_id = dat.customer_id AND dtl.owner_id = dat.owner_id
       WHERE dat.token = $1 AND dat.is_active = true
         AND (dat.expires_at IS NULL OR dat.expires_at > NOW())`,
      [token]
    );

    if (!tokenData.rows[0] || !tokenData.rows[0].telegram_id) {
      return { available: false, reason: 'no_consent' };
    }

    const telegramId = parseInt(tokenData.rows[0].telegram_id, 10);
    return this.getReputationScore(telegramId);
  }

  async calculateReputationScore(telegramId: number): Promise<void> {
    const consentCheck = await query(
      'SELECT consent_given FROM reputation_consents WHERE telegram_id = $1',
      [telegramId]
    );

    if (!consentCheck.rows[0] || !consentCheck.rows[0].consent_given) {
      return;
    }

    // Get all customer_ids linked to this telegram_id across all shops
    const links = await query(
      `SELECT DISTINCT dtl.customer_id, dtl.owner_id
       FROM debtor_telegram_links dtl
       WHERE dtl.telegram_id = $1 AND dtl.customer_id IS NOT NULL`,
      [telegramId.toString()]
    );

    if (links.rows.length === 0) {
      await this.upsertScore(telegramId, {
        total_debts_count: 0,
        closed_debts_count: 0,
        on_time_payments_count: 0,
        late_payments_count: 0,
        avg_delay_days: null,
        score: null,
        shops_count: 0,
      });
      return;
    }

    const shopsCount = new Set(links.rows.map((r: any) => r.owner_id)).size;

    // Get open dispute transaction_ids to exclude
    const customerIds = links.rows.map((r: any) => r.customer_id);
    const disputes = await query(
      `SELECT transaction_id FROM debtor_disputes
       WHERE status = 'open' AND transaction_id IS NOT NULL
         AND customer_id = ANY($1)`,
      [customerIds]
    );
    const disputedTxIds = new Set(disputes.rows.map((r: any) => r.transaction_id));

    // Get all debt transactions for these customers (excluding disputed ones)
    let totalDebtsCount = 0;
    let closedDebtsCount = 0;
    let onTimeCount = 0;
    let lateCount = 0;
    let totalDelayDays = 0;
    let delayCount = 0;

    for (const link of links.rows) {
      const debts = await query(
        `SELECT t.id, t.amount, t.due_date, t.created_at,
          (SELECT COALESCE(SUM(p.amount), 0)
           FROM transactions p
           WHERE p.customer_id = t.customer_id AND p.owner_id = t.owner_id
             AND p.type = 'payment' AND p.created_at >= t.created_at) as paid_amount,
          (SELECT MIN(p.created_at)
           FROM transactions p
           WHERE p.customer_id = t.customer_id AND p.owner_id = t.owner_id
             AND p.type = 'payment' AND p.created_at >= t.created_at) as first_payment_date
         FROM transactions t
         WHERE t.customer_id = $1 AND t.owner_id = $2 AND t.type = 'debt'
         ORDER BY t.created_at`,
        [link.customer_id, link.owner_id]
      );

      for (const debt of debts.rows) {
        if (disputedTxIds.has(debt.id)) continue;

        totalDebtsCount++;
        const paidAmount = parseFloat(debt.paid_amount);
        const debtAmount = parseFloat(debt.amount);

        if (paidAmount >= debtAmount) {
          closedDebtsCount++;

          // due_date NULL bo'lsa, on_time/late kategoriyaga kiritmaymiz
          // faqat due_date mavjud qarzlar asosida score hisoblanadi
          if (!debt.due_date) continue;

          const dueDate = new Date(debt.due_date);
          const firstPaymentDate = debt.first_payment_date ? new Date(debt.first_payment_date) : null;

          if (firstPaymentDate && firstPaymentDate <= dueDate) {
            onTimeCount++;
          } else if (firstPaymentDate) {
            lateCount++;
            const delayMs = firstPaymentDate.getTime() - dueDate.getTime();
            const delayDays = Math.max(0, Math.ceil(delayMs / (1000 * 60 * 60 * 24)));
            totalDelayDays += delayDays;
            delayCount++;
          }
        }
      }
    }

    const ratedDebts = onTimeCount + lateCount;
    const score = ratedDebts > 0
      ? Math.round((onTimeCount / ratedDebts) * 10000) / 100
      : null;

    const avgDelayDays = delayCount > 0
      ? Math.round((totalDelayDays / delayCount) * 100) / 100
      : null;

    await this.upsertScore(telegramId, {
      total_debts_count: totalDebtsCount,
      closed_debts_count: closedDebtsCount,
      on_time_payments_count: onTimeCount,
      late_payments_count: lateCount,
      avg_delay_days: avgDelayDays,
      score,
      shops_count: shopsCount,
    });
  }

  private async upsertScore(telegramId: number, data: {
    total_debts_count: number;
    closed_debts_count: number;
    on_time_payments_count: number;
    late_payments_count: number;
    avg_delay_days: number | null;
    score: number | null;
    shops_count: number;
  }): Promise<void> {
    // Ensure consent row exists
    await query(
      `INSERT INTO reputation_consents (telegram_id, consent_given)
       VALUES ($1, true)
       ON CONFLICT (telegram_id) DO NOTHING`,
      [telegramId]
    );

    await query(
      `INSERT INTO reputation_scores (telegram_id, total_debts_count, closed_debts_count,
        on_time_payments_count, late_payments_count, avg_delay_days, score,
        shops_count, calculation_version, last_calculated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (telegram_id) DO UPDATE SET
         total_debts_count = $2,
         closed_debts_count = $3,
         on_time_payments_count = $4,
         late_payments_count = $5,
         avg_delay_days = $6,
         score = $7,
         shops_count = $8,
         calculation_version = $9,
         last_calculated_at = NOW()`,
      [
        telegramId,
        data.total_debts_count,
        data.closed_debts_count,
        data.on_time_payments_count,
        data.late_payments_count,
        data.avg_delay_days,
        data.score,
        data.shops_count,
        CALCULATION_VERSION,
      ]
    );
  }

  async recalculateAll(): Promise<number> {
    const consented = await query(
      'SELECT telegram_id FROM reputation_consents WHERE consent_given = true'
    );

    let count = 0;
    for (const row of consented.rows) {
      try {
        await this.calculateReputationScore(parseInt(row.telegram_id, 10));
        count++;
      } catch (err: any) {
        logger.error(`Failed to calculate reputation for ${row.telegram_id}: ${err.message}`);
      }
    }

    return count;
  }
}
