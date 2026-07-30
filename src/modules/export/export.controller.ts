import { Request, Response, NextFunction } from 'express';
import * as exportService from './export.service';
import * as api from '../../utils/apiResponse';

export async function exportTransactions(req: Request, res: Response, next: NextFunction) {
  try {
    const { format = 'xlsx', start_date, end_date, customer_id, type } = req.query as any;
    const rows = await exportService.getTransactionsForExport(req.user!.userId, {
      start_date, end_date, customer_id, type,
    });

    if (rows.length === 0) {
      api.error(res, "Eksport uchun ma'lumot topilmadi", 404);
      return;
    }

    const date = new Date().toISOString().split('T')[0];

    if (format === 'csv') {
      const csv = exportService.transactionsToCSV(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="tranzaksiyalar_${date}.csv"`);
      res.send(csv);
    } else {
      const buffer = await exportService.transactionsToExcel(rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="tranzaksiyalar_${date}.xlsx"`);
      res.send(buffer);
    }
  } catch (error) {
    next(error);
  }
}

export async function exportCustomers(req: Request, res: Response, next: NextFunction) {
  try {
    const { format = 'xlsx' } = req.query as any;
    const rows = await exportService.getCustomersForExport(req.user!.userId);

    if (rows.length === 0) {
      api.error(res, "Eksport uchun mijoz topilmadi", 404);
      return;
    }

    const date = new Date().toISOString().split('T')[0];

    if (format === 'csv') {
      const csv = exportService.customersToCSV(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="mijozlar_${date}.csv"`);
      res.send(csv);
    } else {
      const buffer = await exportService.customersToExcel(rows);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="mijozlar_${date}.xlsx"`);
      res.send(buffer);
    }
  } catch (error) {
    next(error);
  }
}
