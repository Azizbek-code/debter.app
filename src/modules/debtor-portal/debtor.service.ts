import crypto from 'crypto';
import { pool, transaction } from '../../config/database';
import { isEncrypted, decrypt } from '../../utils/encryption';
import { getOutstandingBalance, assertPaymentWithinBalance } from '../../utils/debtBalance';
import { logger } from '../../utils/logger';
import { NotificationsService } from '../notifications/notifications.service';
import { escapeHtml } from '../../utils/html';

const notificationsService = new NotificationsService();

export async function generateAccessToken(ownerId: string, customerId: string, phone?: string, expiresInDays = 180) {
  const { rows: customerCheck } = await pool.query(
    `SELECT id FROM customers WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL`,
    [customerId, ownerId]
  );
  if (!customerCheck[0]) throw new Error('Mijoz topilmadi yoki sizga tegishli emas');

  const { rows: activeTokenRows } = await pool.query(
    `SELECT * FROM debtor_access_tokens
     WHERE customer_id = $1 AND owner_id = $2
       AND is_active = true
       AND (expires_at IS NULL OR expires_at > NOW())
     ORDER BY created_at DESC
     LIMIT 1`,
    [customerId, ownerId]
  );

  if (activeTokenRows[0]) {
    const existingToken = activeTokenRows[0];
    const normalizedPhone = phone && phone.trim() ? phone.trim() : existingToken.phone;

    if (normalizedPhone && existingToken.phone !== normalizedPhone) {
      await pool.query(
        `UPDATE debtor_access_tokens SET phone = $1 WHERE id = $2`,
        [normalizedPhone, existingToken.id]
      );
      existingToken.phone = normalizedPhone;
    }

    return existingToken;
  }

  // 16 random bytes -> 32 hex chars. Fits the Telegram deep-link "start"
  // payload limit (64 chars) even with the "debtor_" prefix.
  const token = crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + expiresInDays);

  const { rows } = await pool.query(
    `INSERT INTO debtor_access_tokens (customer_id, owner_id, token, phone, expires_at)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [customerId, ownerId, token, phone || null, expiresAt]
  );

  return rows[0];
}

export async function validateToken(token: string) {
  const { rows } = await pool.query(
    `SELECT dat.*, c.name as customer_name, c.phone as customer_phone,
            p.full_name as owner_name, p.business_name
     FROM debtor_access_tokens dat
     JOIN customers c ON c.id = dat.customer_id
     JOIN profiles p ON p.id = dat.owner_id
     WHERE dat.token = $1 AND dat.is_active = true
       AND (dat.expires_at IS NULL OR dat.expires_at > NOW())`,
    [token]
  );

  if (!rows[0]) return null;

  await pool.query(
    `UPDATE debtor_access_tokens SET last_accessed_at = NOW() WHERE id = $1`,
    [rows[0].id]
  );

  return rows[0];
}

export async function getDebtorSummary(customerId: string, ownerId: string) {
  const [{ rows: balanceRows }, { rows: transactions }, { rows: customer }] = await Promise.all([
    pool.query(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'debt' THEN amount ELSE 0 END), 0) as total_debt,
        COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as total_paid
       FROM transactions
       WHERE customer_id = $1 AND owner_id = $2`,
      [customerId, ownerId]
    ),
    pool.query(
      `SELECT id, amount, type, description, source, due_date, created_at
       FROM transactions
       WHERE customer_id = $1 AND owner_id = $2
       ORDER BY created_at DESC LIMIT 50`,
      [customerId, ownerId]
    ),
    pool.query(
      `SELECT c.name, c.phone, c.phone_encrypted, p.full_name as shop_name, p.business_name, p.phone as shop_phone
       FROM customers c
       JOIN profiles p ON p.id = c.owner_id
       WHERE c.id = $1 AND c.owner_id = $2`,
      [customerId, ownerId]
    ),
  ]);

  const totalDebt = Math.round(parseFloat(balanceRows[0]?.total_debt || '0'));
  const totalPaid = Math.round(parseFloat(balanceRows[0]?.total_paid || '0'));

  if (customer[0] && isEncrypted(customer[0].phone_encrypted)) {
    customer[0].phone = decrypt(customer[0].phone_encrypted, ownerId);
  }

  return {
    customer: customer[0],
    balance: {
      total_debt: totalDebt,
      total_paid: totalPaid,
      remaining: totalDebt - totalPaid,
    },
    transactions,
  };
}

/**
 * Render a beautiful "Nasiya Chek" (IOU receipt) as a standalone HTML page.
 * White background, black text, minimal design with "Powered by Debter AI".
 */
export async function renderReceiptHtml(ownerId: string, customerId: string): Promise<string | null> {
  const { rows: customerRows } = await pool.query(
    `SELECT c.name, c.phone, c.phone_encrypted,
            p.full_name as owner_name, p.business_name, p.phone as owner_phone
     FROM customers c
     JOIN profiles p ON p.id = c.owner_id
     WHERE c.id = $1 AND c.owner_id = $2 AND c.deleted_at IS NULL`,
    [customerId, ownerId]
  );

  if (customerRows.length === 0) return null;

  const customer = customerRows[0];
  const customerPhone = customer.phone_encrypted && isEncrypted(customer.phone_encrypted)
    ? decrypt(customer.phone_encrypted, ownerId)
    : customer.phone;

  const { rows: txRows } = await pool.query(
    `SELECT amount, type, description, created_at
     FROM transactions
     WHERE customer_id = $1 AND owner_id = $2
     ORDER BY created_at DESC LIMIT 20`,
    [customerId, ownerId]
  );

  let totalDebt = 0;
  let totalPaid = 0;
  for (const tx of txRows) {
    if (tx.type === 'debt') totalDebt += parseFloat(tx.amount);
    else totalPaid += parseFloat(tx.amount);
  }
  const outstanding = totalDebt - totalPaid;

  const fmt = (n: number) => new Intl.NumberFormat('uz-UZ').format(n);
  const shopName = customer.business_name || customer.owner_name || 'Do\'kon';
  const date = new Intl.DateTimeFormat('uz-UZ', {
    day: '2-digit', month: 'long', year: 'numeric',
  }).format(new Date());

  const itemsHtml = txRows.length > 0
    ? txRows.map((tx) => {
        const icon = tx.type === 'debt' ? 'Qarz' : 'To\'lov';
        const value = `${fmt(parseFloat(tx.amount))} so'm`;
        const label = `${icon}: ${tx.description ? escapeHtml(tx.description) : (tx.type === 'debt' ? 'Nasiya' : 'To\'lov')}`;
        return `<div style="display:flex;justify-content:space-between;align-items:baseline;font-size:13px;line-height:1.5;margin-top:2px;">
          <span style="color:#333333;padding-right:12px;">${label}</span>
          <span style="font-weight:600;white-space:nowrap;">${value}</span>
        </div>`;
      }).join('')
    : '<div style="font-size:12px;color:#888888;margin-top:6px;">Tranzaksiyalar topilmadi</div>';

  const statusText = outstanding > 0
    ? `<span style="color:#E74C3C;font-weight:700;">Holati: Nasiya</span>`
    : `<span style="color:#27AE60;font-weight:700;">Holati: To'langan ✅</span>`;

  return `<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Nasiya cheki — ${escapeHtml(shopName)}</title>
</head>
<body style="margin:0;background:#ffffff;color:#111111;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
<div style="max-width:360px;margin:0 auto;padding:20px 18px 16px;box-sizing:border-box;">

  <div style="text-align:center;">
    <div style="font-size:18px;font-weight:800;letter-spacing:0.4px;line-height:1.25;">${escapeHtml(shopName)}</div>
    <div style="font-size:11px;color:#555555;margin-top:4px;line-height:1.4;">
      Ega: ${escapeHtml(customer.owner_name || '')}${customer.owner_phone ? ` • Tel: ${escapeHtml(customer.owner_phone)}` : ''}
    </div>
    <div style="font-size:11px;color:#666666;margin-top:3px;">${escapeHtml(date)}</div>
  </div>

  <div style="border-top:1px dashed #bbbbbb;margin:12px 0;"></div>

  <div style="font-size:11px;color:#888888;letter-spacing:1px;text-transform:uppercase;">Mijoz</div>
  <div style="font-size:15px;font-weight:700;margin-top:3px;">${escapeHtml(customer.name)}</div>
  ${customerPhone ? `<div style="font-size:11px;color:#666666;margin-top:2px;">Tel: ${escapeHtml(customerPhone)}</div>` : ''}

  <div style="margin-top:12px;">${itemsHtml}</div>

  <div style="margin-top:14px;background:#f2f7f3;border:1px solid #dcebe0;padding:10px 12px;">
    <div style="font-size:11px;color:#555555;letter-spacing:1px;text-transform:uppercase;">Jami summa</div>
    <div style="font-size:24px;font-weight:800;margin-top:2px;font-variant-numeric:tabular-nums;">
      ${fmt(Math.max(outstanding, 0))} <span style="font-size:14px;font-weight:700;color:#27AE60;">SO'M</span>
    </div>
  </div>

  <div style="margin-top:10px;font-size:13px;font-weight:600;">${statusText}</div>

  <div style="border-top:1px dashed #bbbbbb;margin:14px 0 12px;"></div>

  <div style="font-size:10.5px;color:#555555;line-height:1.5;text-align:justify;">
    Ushbu raqamli hujjat Debter AI tizimi orqali avtomatik shakllantirildi va to'liq yuridik kuchga ega.
  </div>

  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;">
    <div style="font-size:12px;font-weight:700;">
      Powered by <span style="color:#E74C3C;">Debter AI</span>
      <div style="font-size:10px;color:#888888;font-weight:400;margin-top:1px;">debter.uz</div>
    </div>
  </div>

</div>
</body>
</html>`;
}

export async function submitPaymentRequest(
  customerId: string,
  ownerId: string,
  amount: number,
  proofUrl?: string,
  note?: string
) {
  const { rows } = await pool.query(
    `INSERT INTO debtor_payment_requests (customer_id, owner_id, amount, proof_url, note)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [customerId, ownerId, amount, proofUrl || null, note || null]
  );

  try {
    const { rows: customerRows } = await pool.query(
      'SELECT name FROM customers WHERE id = $1',
      [customerId]
    );
    const customerName = customerRows[0]?.name || 'Qarzdor';
    const formattedAmount = new Intl.NumberFormat('uz-UZ').format(amount) + ' UZS';

    await notificationsService.sendPushNotification(
      ownerId,
      'Yangi to\'lov so\'rovi',
      `${customerName}: ${formattedAmount} to\'lov so\'rovini yubordi`,
      { type: 'payment_request' }
    );
  } catch (error: any) {
    logger.warn(`Failed to push payment-request notification: ${error.message}`);
  }

  return rows[0];
}

export async function submitDispute(
  customerId: string,
  ownerId: string,
  transactionId: string | null,
  reason: string
) {
  const { rows } = await pool.query(
    `INSERT INTO debtor_disputes (customer_id, owner_id, transaction_id, reason)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [customerId, ownerId, transactionId, reason]
  );
  return rows[0];
}

export async function getPaymentRequests(ownerId: string, status?: string) {
  let query = `
    SELECT dpr.*, c.name as customer_name, c.phone as customer_phone
    FROM debtor_payment_requests dpr
    JOIN customers c ON c.id = dpr.customer_id
    WHERE dpr.owner_id = $1`;
  const params: any[] = [ownerId];

  if (status) {
    params.push(status);
    query += ` AND dpr.status = $${params.length}`;
  }

  query += ` ORDER BY dpr.created_at DESC`;
  const { rows } = await pool.query(query, params);
  return rows;
}

export async function reviewPaymentRequest(ownerId: string, requestId: string, action: 'approved' | 'rejected') {
  return transaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE debtor_payment_requests
       SET status = $1, reviewed_at = NOW()
       WHERE id = $2 AND owner_id = $3 AND status = 'pending'
       RETURNING *`,
      [action, requestId, ownerId]
    );

    if (rows[0] && action === 'approved') {
      // Never allow a portal payment to exceed what the customer still owes.
      const balance = await getOutstandingBalance(ownerId, rows[0].customer_id);
      assertPaymentWithinBalance(rows[0].amount, balance);

      await client.query(
        `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
         VALUES ($1, $2, $3, 'payment', $4, 'debtor_portal')`,
        [ownerId, rows[0].customer_id, rows[0].amount, `Qarzdor portali orqali to'lov: ${rows[0].note || ''}`]
      );
    }

    return rows[0];
  });
}

export async function getDisputes(ownerId: string, status?: string) {
  let query = `
    SELECT dd.*, c.name as customer_name, t.amount as transaction_amount
    FROM debtor_disputes dd
    JOIN customers c ON c.id = dd.customer_id
    LEFT JOIN transactions t ON t.id = dd.transaction_id
    WHERE dd.owner_id = $1`;
  const params: any[] = [ownerId];

  if (status) {
    params.push(status);
    query += ` AND dd.status = $${params.length}`;
  }

  query += ` ORDER BY dd.created_at DESC`;
  const { rows } = await pool.query(query, params);
  return rows;
}

export async function resolveDispute(ownerId: string, disputeId: string, action: 'resolved' | 'rejected', resolution?: string) {
  const { rows } = await pool.query(
    `UPDATE debtor_disputes
     SET status = $1, resolution = $2, resolved_at = NOW()
     WHERE id = $3 AND owner_id = $4 AND status = 'open'
     RETURNING *`,
    [action, resolution || null, disputeId, ownerId]
  );
  return rows[0];
}

export async function getCustomerTokens(ownerId: string, customerId: string) {
  const { rows } = await pool.query(
    `SELECT id, token, phone, is_active, last_accessed_at, expires_at, created_at
     FROM debtor_access_tokens
     WHERE owner_id = $1 AND customer_id = $2
     ORDER BY created_at DESC`,
    [ownerId, customerId]
  );
  return rows;
}

export async function revokeToken(ownerId: string, tokenId: string) {
  const { rows } = await pool.query(
    `UPDATE debtor_access_tokens SET is_active = false
     WHERE id = $1 AND owner_id = $2 RETURNING *`,
    [tokenId, ownerId]
  );
  return rows[0];
}
