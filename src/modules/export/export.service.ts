import ExcelJS from 'exceljs';
import { stringify } from 'csv-stringify/sync';
import { query } from '../../config/database';
import { decrypt, isEncrypted } from '../../utils/encryption';

interface ExportFilters {
  start_date?: string;
  end_date?: string;
  customer_id?: string;
  type?: 'debt' | 'payment';
}

export async function getTransactionsForExport(ownerId: string, filters: ExportFilters) {
  let sql = `
    SELECT t.amount, t.amount_encrypted, t.type, t.description, t.description_encrypted, t.source, t.created_at,
      c.name as customer_name, c.phone as customer_phone, c.phone_encrypted as customer_phone_encrypted
    FROM transactions t
    JOIN customers c ON c.id = t.customer_id
    WHERE t.owner_id = $1`;
  const params: any[] = [ownerId];

  if (filters.start_date) {
    params.push(filters.start_date);
    sql += ` AND t.created_at >= $${params.length}`;
  }
  if (filters.end_date) {
    params.push(filters.end_date);
    sql += ` AND t.created_at <= $${params.length}::date + interval '1 day'`;
  }
  if (filters.customer_id) {
    params.push(filters.customer_id);
    sql += ` AND t.customer_id = $${params.length}`;
  }
  if (filters.type) {
    params.push(filters.type);
    sql += ` AND t.type = $${params.length}`;
  }

  sql += ` ORDER BY t.created_at DESC`;
  const { rows } = await query(sql, params);

  return rows.map(row => {
    const r = { ...row };
    if (isEncrypted(r.description_encrypted)) {
      r.description = decrypt(r.description_encrypted, ownerId);
    }
    if (isEncrypted(r.customer_phone_encrypted)) {
      r.customer_phone = decrypt(r.customer_phone_encrypted, ownerId);
    }
    delete r.amount_encrypted;
    delete r.description_encrypted;
    delete r.customer_phone_encrypted;
    return r;
  });
}

export async function getCustomersForExport(ownerId: string) {
  const { rows } = await query(
    `SELECT c.name, c.phone, c.phone_encrypted, c.email, c.email_encrypted, c.notes, c.notes_encrypted, c.created_at,
       COALESCE(SUM(CASE WHEN t.type = 'debt' THEN t.amount ELSE 0 END), 0) as total_debt,
       COALESCE(SUM(CASE WHEN t.type = 'payment' THEN t.amount ELSE 0 END), 0) as total_paid
     FROM customers c
     LEFT JOIN transactions t ON t.customer_id = c.id
     WHERE c.owner_id = $1 AND c.deleted_at IS NULL
     GROUP BY c.id, c.name, c.phone, c.phone_encrypted, c.email, c.email_encrypted, c.notes, c.notes_encrypted, c.created_at
     ORDER BY c.name`,
    [ownerId]
  );

  return rows.map(row => {
    const r = { ...row };
    if (isEncrypted(r.phone_encrypted)) r.phone = decrypt(r.phone_encrypted, ownerId);
    if (isEncrypted(r.email_encrypted)) r.email = decrypt(r.email_encrypted, ownerId);
    if (isEncrypted(r.notes_encrypted)) r.notes = decrypt(r.notes_encrypted, ownerId);
    delete r.phone_encrypted;
    delete r.email_encrypted;
    delete r.notes_encrypted;
    return r;
  });
}

export function transactionsToCSV(rows: any[]): string {
  const data = rows.map(r => ({
    'Mijoz': r.customer_name,
    'Telefon': r.customer_phone || '',
    'Summa': r.amount,
    'Tur': r.type === 'debt' ? 'Qarz' : "To'lov",
    'Izoh': r.description || '',
    'Manba': r.source || '',
    'Sana': new Date(r.created_at).toLocaleDateString('uz-UZ'),
  }));
  return stringify(data, { header: true, bom: true });
}

export function customersToCSV(rows: any[]): string {
  const data = rows.map(r => ({
    'Mijoz': r.name,
    'Telefon': r.phone || '',
    'Email': r.email || '',
    'Jami qarz': r.total_debt,
    "Jami to'langan": r.total_paid,
    'Qoldiq': r.total_debt - r.total_paid,
    'Izoh': r.notes || '',
    "Ro'yxatdan o'tgan": new Date(r.created_at).toLocaleDateString('uz-UZ'),
  }));
  return stringify(data, { header: true, bom: true });
}

export async function transactionsToExcel(rows: any[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tranzaksiyalar');

  ws.columns = [
    { header: 'Mijoz', key: 'customer', width: 25 },
    { header: 'Telefon', key: 'phone', width: 15 },
    { header: 'Summa', key: 'amount', width: 15 },
    { header: 'Tur', key: 'type', width: 10 },
    { header: 'Izoh', key: 'desc', width: 30 },
    { header: 'Manba', key: 'source', width: 12 },
    { header: 'Sana', key: 'date', width: 15 },
  ];

  ws.getRow(1).font = { bold: true };

  rows.forEach(r => {
    ws.addRow({
      customer: r.customer_name,
      phone: r.customer_phone || '',
      amount: r.amount,
      type: r.type === 'debt' ? 'Qarz' : "To'lov",
      desc: r.description || '',
      source: r.source || '',
      date: new Date(r.created_at).toLocaleDateString('uz-UZ'),
    });
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function customersToExcel(rows: any[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mijozlar');

  ws.columns = [
    { header: 'Mijoz', key: 'name', width: 25 },
    { header: 'Telefon', key: 'phone', width: 15 },
    { header: 'Email', key: 'email', width: 20 },
    { header: 'Jami qarz', key: 'debt', width: 15 },
    { header: "Jami to'langan", key: 'paid', width: 15 },
    { header: 'Qoldiq', key: 'balance', width: 15 },
    { header: 'Izoh', key: 'notes', width: 25 },
    { header: 'Sana', key: 'date', width: 15 },
  ];

  ws.getRow(1).font = { bold: true };

  rows.forEach(r => {
    ws.addRow({
      name: r.name,
      phone: r.phone || '',
      email: r.email || '',
      debt: r.total_debt,
      paid: r.total_paid,
      balance: r.total_debt - r.total_paid,
      notes: r.notes || '',
      date: new Date(r.created_at).toLocaleDateString('uz-UZ'),
    });
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
