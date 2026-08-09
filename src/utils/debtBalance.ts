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
  return parseInt(res.rows[0]?.balance || 0, 10);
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
        `To'lov qarz miqdoridan oshib keta olmaydi. Qoldiq qarz: ${balance.toLocaleString('uz-UZ')} so'm`
      ),
      { statusCode: 400 }
    );
  }
}
