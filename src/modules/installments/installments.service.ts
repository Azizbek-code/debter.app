import { query } from '../../config/database';

export class InstallmentsService {
  async createContract(ownerId: string, data: {
    customer_id: string;
    type: 'nasiya' | 'murobaha';
    product_name: string;
    product_description?: string;
    original_price: number;
    markup_percent?: number;
    down_payment?: number;
    installment_count: number;
    payment_day?: number;
    start_date: string;
    contract_number?: string;
    notes?: string;
    guarantor_name?: string;
    guarantor_phone?: string;
    guarantor_id_number?: string;
    customer_passport?: string;
    customer_address?: string;
  }) {
    const markupPercent = data.type === 'murobaha' ? (data.markup_percent || 0) : 0;
    const markupAmount = data.original_price * (markupPercent / 100);
    const totalPrice = data.original_price + markupAmount;
    const downPayment = data.down_payment || 0;
    const remainingAmount = totalPrice - downPayment;
    const installmentAmount = Math.ceil(remainingAmount / data.installment_count);
    const paymentDay = data.payment_day || 1;

    const startDate = new Date(data.start_date);
    const endDate = new Date(startDate);
    endDate.setMonth(endDate.getMonth() + data.installment_count);

    const contractResult = await query(
      `INSERT INTO installment_contracts
       (owner_id, customer_id, type, product_name, product_description,
        original_price, markup_amount, total_price, down_payment, remaining_amount,
        installment_count, installment_amount, payment_day,
        contract_date, start_date, end_date, status, contract_number, notes,
        guarantor_name, guarantor_phone, guarantor_id_number,
        customer_passport, customer_address)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,CURRENT_DATE,$14,$15,'active',$16,$17,$18,$19,$20,$21,$22)
       RETURNING *`,
      [
        ownerId, data.customer_id, data.type, data.product_name, data.product_description || null,
        data.original_price, markupAmount, totalPrice, downPayment, remainingAmount,
        data.installment_count, installmentAmount, paymentDay,
        data.start_date, endDate.toISOString().split('T')[0],
        data.contract_number || null, data.notes || null,
        data.guarantor_name || null, data.guarantor_phone || null, data.guarantor_id_number || null,
        data.customer_passport || null, data.customer_address || null,
      ]
    );

    const contract = contractResult.rows[0];

    // Generate payment schedule
    for (let i = 1; i <= data.installment_count; i++) {
      const dueDate = new Date(startDate);
      dueDate.setMonth(dueDate.getMonth() + i);
      dueDate.setDate(paymentDay);

      const isLast = i === data.installment_count;
      const amount = isLast
        ? remainingAmount - (installmentAmount * (data.installment_count - 1))
        : installmentAmount;

      await query(
        `INSERT INTO installment_payments (contract_id, owner_id, payment_number, due_date, amount, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [contract.id, ownerId, i, dueDate.toISOString().split('T')[0], Math.max(amount, 0)]
      );
    }

    // Record down payment as transaction
    if (downPayment > 0) {
      await query(
        `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
         VALUES ($1, $2, $3, 'payment', $4, 'installment')`,
        [ownerId, data.customer_id, downPayment, `Oldindan to'lov: ${data.product_name}`]
      );
    }

    // Record total debt as transaction
    await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
       VALUES ($1, $2, $3, 'debt', $4, 'installment')`,
      [ownerId, data.customer_id, totalPrice, `${data.type === 'murobaha' ? 'Murobaha' : 'Nasiya'}: ${data.product_name}`]
    );

    return { contract, schedule: await this.getPaymentSchedule(contract.id) };
  }

  async listContracts(ownerId: string, filters: {
    status?: string;
    type?: string;
    customer_id?: string;
    page?: number;
    limit?: number;
  }) {
    const { status, type, customer_id, page = 1, limit = 20 } = filters;
    const offset = (page - 1) * limit;
    const params: any[] = [ownerId];
    let paramCount = 2;

    let sql = `
      SELECT ic.*, c.name as customer_name, c.phone as customer_phone,
        (SELECT COUNT(*) FROM installment_payments ip WHERE ip.contract_id = ic.id AND ip.status = 'paid') as paid_count,
        (SELECT COALESCE(SUM(ip.paid_amount), 0) FROM installment_payments ip WHERE ip.contract_id = ic.id) as total_paid
      FROM installment_contracts ic
      JOIN customers c ON c.id = ic.customer_id
      WHERE ic.owner_id = $1
    `;

    if (status) {
      sql += ` AND ic.status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    if (type) {
      sql += ` AND ic.type = $${paramCount}`;
      params.push(type);
      paramCount++;
    }

    if (customer_id) {
      sql += ` AND ic.customer_id = $${paramCount}`;
      params.push(customer_id);
      paramCount++;
    }

    sql += ` ORDER BY ic.created_at DESC LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await query(sql, params);

    const countResult = await query(
      'SELECT COUNT(*) FROM installment_contracts WHERE owner_id = $1' +
      (status ? ` AND status = '${status}'` : '') +
      (type ? ` AND type = '${type}'` : ''),
      [ownerId]
    );

    return { contracts: result.rows, total: parseInt(countResult.rows[0].count), page, limit };
  }

  async getContract(ownerId: string, contractId: string) {
    const result = await query(
      `SELECT ic.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email
       FROM installment_contracts ic
       JOIN customers c ON c.id = ic.customer_id
       WHERE ic.id = $1 AND ic.owner_id = $2`,
      [contractId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Shartnoma topilmadi'), { statusCode: 404 });
    }

    const contract = result.rows[0];
    const schedule = await this.getPaymentSchedule(contractId);

    return { contract, schedule };
  }

  async getPaymentSchedule(contractId: string) {
    const result = await query(
      `SELECT * FROM installment_payments
       WHERE contract_id = $1
       ORDER BY payment_number`,
      [contractId]
    );
    return result.rows;
  }

  async recordPayment(ownerId: string, paymentId: string, amount: number, notes?: string) {
    const payment = await query(
      `SELECT ip.*, ic.customer_id, ic.product_name
       FROM installment_payments ip
       JOIN installment_contracts ic ON ic.id = ip.contract_id
       WHERE ip.id = $1 AND ip.owner_id = $2`,
      [paymentId, ownerId]
    );

    if (payment.rows.length === 0) {
      throw Object.assign(new Error('To\'lov topilmadi'), { statusCode: 404 });
    }

    const p = payment.rows[0];
    const newPaidAmount = parseFloat(p.paid_amount) + amount;
    const status = newPaidAmount >= parseFloat(p.amount) ? 'paid' : 'partial';

    await query(
      `UPDATE installment_payments SET paid_amount = $1, status = $2, paid_date = CURRENT_DATE, notes = $3
       WHERE id = $4`,
      [newPaidAmount, status, notes || null, paymentId]
    );

    // Record as transaction
    await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
       VALUES ($1, $2, $3, 'payment', $4, 'installment')`,
      [ownerId, p.customer_id, amount, `Nasiya to'lov #${p.payment_number}: ${p.product_name}`]
    );

    // Check if all payments are done
    const remaining = await query(
      `SELECT COUNT(*) FROM installment_payments
       WHERE contract_id = $1 AND status NOT IN ('paid', 'skipped')`,
      [p.contract_id]
    );

    if (parseInt(remaining.rows[0].count) === 0) {
      await query(
        "UPDATE installment_contracts SET status = 'completed' WHERE id = $1",
        [p.contract_id]
      );
    }

    return { payment_id: paymentId, paid_amount: newPaidAmount, status };
  }

  async cancelContract(ownerId: string, contractId: string) {
    const result = await query(
      `UPDATE installment_contracts SET status = 'cancelled'
       WHERE id = $1 AND owner_id = $2 AND status IN ('draft', 'active')
       RETURNING *`,
      [contractId, ownerId]
    );

    if (result.rows.length === 0) {
      throw Object.assign(new Error('Shartnoma topilmadi yoki bekor qilib bo\'lmaydi'), { statusCode: 404 });
    }

    return result.rows[0];
  }

  async getDashboard(ownerId: string) {
    const stats = await query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'active') as active_contracts,
        COUNT(*) FILTER (WHERE status = 'completed') as completed_contracts,
        COUNT(*) FILTER (WHERE status = 'overdue') as overdue_contracts,
        COALESCE(SUM(remaining_amount) FILTER (WHERE status = 'active'), 0) as total_active_debt,
        COALESCE(SUM(total_price) FILTER (WHERE status = 'completed'), 0) as total_completed,
        COUNT(*) FILTER (WHERE type = 'nasiya') as nasiya_count,
        COUNT(*) FILTER (WHERE type = 'murobaha') as murobaha_count
       FROM installment_contracts WHERE owner_id = $1`,
      [ownerId]
    );

    const upcomingPayments = await query(
      `SELECT ip.*, ic.product_name, c.name as customer_name
       FROM installment_payments ip
       JOIN installment_contracts ic ON ic.id = ip.contract_id
       JOIN customers c ON c.id = ic.customer_id
       WHERE ip.owner_id = $1 AND ip.status = 'pending' AND ip.due_date <= CURRENT_DATE + INTERVAL '7 days'
       ORDER BY ip.due_date
       LIMIT 10`,
      [ownerId]
    );

    return { stats: stats.rows[0], upcoming_payments: upcomingPayments.rows };
  }

  async getOverduePayments(ownerId: string) {
    const result = await query(
      `SELECT ip.*, ic.product_name, ic.type, c.name as customer_name, c.phone as customer_phone,
        (CURRENT_DATE - ip.due_date) as days_overdue
       FROM installment_payments ip
       JOIN installment_contracts ic ON ic.id = ip.contract_id
       JOIN customers c ON c.id = ic.customer_id
       WHERE ip.owner_id = $1 AND ip.status = 'pending' AND ip.due_date < CURRENT_DATE
       ORDER BY ip.due_date`,
      [ownerId]
    );
    return result.rows;
  }

  // Templates
  async createTemplate(ownerId: string, data: {
    name: string;
    type: 'nasiya' | 'murobaha';
    default_installment_count?: number;
    default_markup_percent?: number;
    template_text?: string;
  }) {
    const result = await query(
      `INSERT INTO contract_templates (owner_id, name, type, default_installment_count, default_markup_percent, template_text)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [ownerId, data.name, data.type, data.default_installment_count || 6, data.default_markup_percent || 0, data.template_text || null]
    );
    return result.rows[0];
  }

  async listTemplates(ownerId: string) {
    const result = await query(
      'SELECT * FROM contract_templates WHERE owner_id = $1 ORDER BY name',
      [ownerId]
    );
    return result.rows;
  }

  async deleteTemplate(ownerId: string, templateId: string) {
    const result = await query(
      'DELETE FROM contract_templates WHERE id = $1 AND owner_id = $2 RETURNING id',
      [templateId, ownerId]
    );
    if (result.rows.length === 0) {
      throw Object.assign(new Error('Shablon topilmadi'), { statusCode: 404 });
    }
  }

  async generateContractText(ownerId: string, contractId: string) {
    const { contract } = await this.getContract(ownerId, contractId);

    const text = `
NASIYA SAVDO SHARTNOMASI #${contract.contract_number || contract.id.slice(0, 8).toUpperCase()}

Sana: ${new Date(contract.contract_date).toLocaleDateString('uz-UZ')}

SOTUVCHI: ________________________________
XARIDOR: ${contract.customer_name}
Passport: ${contract.customer_passport || '_______________'}
Manzil: ${contract.customer_address || '_______________'}

MAHSULOT: ${contract.product_name}
${contract.product_description ? `Tavsif: ${contract.product_description}` : ''}

NARXI:
- Asl narxi: ${formatMoney(contract.original_price)}
${contract.type === 'murobaha' ? `- Murobaha ustamasi: ${formatMoney(contract.markup_amount)}` : ''}
- Jami narx: ${formatMoney(contract.total_price)}
- Oldindan to'lov: ${formatMoney(contract.down_payment)}
- Qoldiq qarz: ${formatMoney(contract.remaining_amount)}

TO'LOV JADVALI:
- Muddat: ${contract.installment_count} oy
- Oylik to'lov: ${formatMoney(contract.installment_amount)}
- Har oyning ${contract.payment_day}-sanasi

${contract.guarantor_name ? `KAFIL: ${contract.guarantor_name}\nTelefon: ${contract.guarantor_phone || '___'}\nID: ${contract.guarantor_id_number || '___'}` : ''}

Sotuvchi imzosi: _____________     Xaridor imzosi: _____________

${contract.guarantor_name ? 'Kafil imzosi: _____________' : ''}
`.trim();

    return text;
  }
}

function formatMoney(amount: number | string): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  return new Intl.NumberFormat('uz-UZ').format(num) + " so'm";
}
