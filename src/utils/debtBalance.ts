import { query } from '../config/database';

/**
 * A customer's current outstanding balance = total debts - total payments.
 * This is the hard ceiling for any payment: you cannot pay more than what is owed.
 * Amounts are read from the plaintext `amount` column, which is always kept in
 * sync for aggregate queries even when server-side encryption is enabled.
 */
export async function getOutstandingBalance(ownerId: string, customerId: string): Promise<number> {
  const res = await query(
    `SELECT COALESCE(
       SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END) -
       SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as balance
     FROM transactions WHERE owner_id = $1 AND customer_id = $2`,
    [ownerId, customerId]
  );
  return Math.round(parseFloat(res.rows[0]?.balance || 0));
}

/**
 * Throws a 400 when a payment exceeds the outstanding balance so callers never
 * record an over-payment. The message carries the exact remaining balance so the
 * client (and the user) knows the maximum allowed amount.
 */
export function assertPaymentWithinBalance(amount: number, balance: number): void {
  if (amount > balance) {
    throw Object.assign(
      new Error(
        `To'lov qarz miqdoridan oshib keta olmaydi. Qoldiq qarz: ${Math.round(balance).toLocaleString('uz-UZ')} so'm`
      ),
      { statusCode: 400 }
    );
  }
}

/**
 * FIFO (first-in-first-out) payment allocation across a customer's debts.
 *
 * Payments are consumed against the oldest debt first, so the "paid amount" of a
 * specific debt is not inflated by payments that should be credited to newer
 * debts. This replaces the naive "payments recorded after this debt" subquery,
 * which double-counted payments across multiple debts.
 *
 * Emits a CTE block usable in any query where `ownerId` is bound (default $1):
 *   - `_debt`        : every debt with a running total of older debts
 *                      (cum_debt_before) plus amount/due_date/created_at
 *   - `_cust_paid`   : total payments per customer
 */
export function fifoPaidDebtsCte(ownerParam: string = '$1'): string {
  return `
    WITH _pay AS (
      SELECT customer_id, amount,
        SUM(amount) OVER (PARTITION BY customer_id ORDER BY created_at, id) AS cum_pay
      FROM transactions WHERE owner_id = ${ownerParam} AND type = 'payment'
    ),
    _cust_paid AS (
      SELECT customer_id, SUM(amount) AS total_paid FROM _pay GROUP BY customer_id
    ),
    _debt AS (
      SELECT id, owner_id, customer_id, amount, due_date, created_at,
        COALESCE(SUM(amount) OVER (PARTITION BY customer_id ORDER BY created_at, id
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS cum_debt_before
      FROM transactions WHERE owner_id = ${ownerParam} AND type = 'debt'
    )
  `;
}

/**
 * Paid allocation for the outer debt row (join against `_debt d` and
 * `_cust_paid cp`). = how much of this specific debt has been repaid under FIFO.
 */
export function fifoPaidForDebt(dAlias: string = 'd', cpAlias: string = 'cp'): string {
  return `GREATEST(0, LEAST(${dAlias}.amount, COALESCE(${cpAlias}.total_paid, 0) - ${dAlias}.cum_debt_before))`;
}
