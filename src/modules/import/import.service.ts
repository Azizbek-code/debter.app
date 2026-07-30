import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { query } from '../../config/database';
import { findBestMatch } from '../../utils/fuzzyMatch';

export interface ImportRow {
  customer_name: string;
  amount: number;
  type: 'debt' | 'payment';
  description?: string;
  date?: string;
}

export interface PreviewEntry extends ImportRow {
  row_number: number;
  matched_customer?: { id: string; name: string } | null;
  match_confidence: number;
  error?: string;
}

export async function parseFile(buffer: Buffer, mimetype: string): Promise<ImportRow[]> {
  if (mimetype === 'text/csv' || mimetype === 'application/csv') {
    return parseCSV(buffer);
  } else {
    return parseExcel(buffer as any);
  }
}

function parseCSV(buffer: Buffer): ImportRow[] {
  const content = buffer.toString('utf-8').replace(/^﻿/, '');
  const records = parse(content, { columns: true, skip_empty_lines: true, trim: true });
  return records.map(normalizeRow);
}

async function parseExcel(buffer: any): Promise<ImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Excel faylda sheet topilmadi');

  const headers: string[] = [];
  const rows: ImportRow[] = [];

  ws.eachRow((row, rowNum) => {
    if (rowNum === 1) {
      row.eachCell((cell) => headers.push(String(cell.value || '').toLowerCase().trim()));
      return;
    }
    const obj: any = {};
    row.eachCell((cell, colNum) => {
      obj[headers[colNum - 1] || `col${colNum}`] = cell.value;
    });
    rows.push(normalizeRow(obj));
  });

  return rows;
}

function normalizeRow(row: any): ImportRow {
  const nameKeys = ['mijoz', 'customer_name', 'customer', 'ism', 'name', 'nomi'];
  const amountKeys = ['summa', 'amount', 'sum', 'miqdor'];
  const typeKeys = ['tur', 'type', 'tip'];
  const descKeys = ['izoh', 'description', 'desc', 'tavsif', 'eslatma'];
  const dateKeys = ['sana', 'date', 'vaqt'];

  const find = (keys: string[]) => {
    for (const k of keys) {
      const val = row[k] ?? row[k.charAt(0).toUpperCase() + k.slice(1)];
      if (val !== undefined && val !== null && val !== '') return val;
    }
    return undefined;
  };

  const typeRaw = String(find(typeKeys) || '').toLowerCase();
  let type: 'debt' | 'payment' = 'debt';
  if (typeRaw.includes('to\'lov') || typeRaw.includes('tolov') || typeRaw.includes('payment') || typeRaw.includes('paid')) {
    type = 'payment';
  }

  return {
    customer_name: String(find(nameKeys) || '').trim(),
    amount: parseFloat(String(find(amountKeys) || '0').replace(/[^\d.]/g, '')) || 0,
    type,
    description: find(descKeys) ? String(find(descKeys)) : undefined,
    date: find(dateKeys) ? String(find(dateKeys)) : undefined,
  };
}

export async function previewImport(ownerId: string, rows: ImportRow[]): Promise<{ entries: PreviewEntry[]; errors: string[] }> {
  const { rows: customers } = await query(
    'SELECT id, name FROM customers WHERE owner_id = $1 AND deleted_at IS NULL',
    [ownerId]
  );

  const entries: PreviewEntry[] = [];
  const errors: string[] = [];

  rows.forEach((row, idx) => {
    const rowNum = idx + 2;

    if (!row.customer_name) {
      errors.push(`Qator ${rowNum}: Mijoz ismi ko'rsatilmagan`);
      entries.push({ ...row, row_number: rowNum, matched_customer: null, match_confidence: 0, error: 'Mijoz ismi yo\'q' });
      return;
    }
    if (!row.amount || row.amount <= 0) {
      errors.push(`Qator ${rowNum}: Summa noto'g'ri (${row.amount})`);
      entries.push({ ...row, row_number: rowNum, matched_customer: null, match_confidence: 0, error: 'Summa noto\'g\'ri' });
      return;
    }

    const match = findBestMatch(customers, row.customer_name);
    entries.push({
      ...row,
      row_number: rowNum,
      matched_customer: match.match,
      match_confidence: match.confidence,
    });
  });

  return { entries, errors };
}

export async function confirmImport(ownerId: string, entries: Array<{
  customer_id?: string;
  customer_name: string;
  amount: number;
  type: 'debt' | 'payment';
  description?: string;
}>) {
  const results = [];

  for (const entry of entries) {
    let customerId = entry.customer_id;

    if (!customerId) {
      const existing = await query(
        'SELECT id FROM customers WHERE owner_id = $1 AND LOWER(name) = LOWER($2) AND deleted_at IS NULL',
        [ownerId, entry.customer_name]
      );
      if (existing.rows[0]) {
        customerId = existing.rows[0].id;
      } else {
        const created = await query(
          'INSERT INTO customers (owner_id, name) VALUES ($1, $2) RETURNING id',
          [ownerId, entry.customer_name]
        );
        customerId = created.rows[0].id;
      }
    }

    const tx = await query(
      `INSERT INTO transactions (owner_id, customer_id, amount, type, description, source)
       VALUES ($1, $2, $3, $4, $5, 'import') RETURNING *`,
      [ownerId, customerId, entry.amount, entry.type, entry.description || null]
    );
    results.push(tx.rows[0]);
  }

  return results;
}
