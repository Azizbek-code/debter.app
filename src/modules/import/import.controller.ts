import { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import * as importService from './import.service';
import * as api from '../../utils/apiResponse';

export async function previewImport(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) {
      api.error(res, 'CSV yoki Excel fayl yuklang', 400);
      return;
    }

    const buffer = fs.readFileSync(req.file.path);
    let rows;
    try {
      rows = await importService.parseFile(buffer, req.file.mimetype);
    } finally {
      fs.unlink(req.file.path, () => {});
    }

    if (rows.length === 0) {
      api.error(res, "Faylda ma'lumot topilmadi", 400);
      return;
    }

    const preview = await importService.previewImport(req.user!.userId, rows);
    api.success(res, {
      data: {
        total_rows: rows.length,
        valid_rows: preview.entries.filter(e => !e.error).length,
        entries: preview.entries,
        errors: preview.errors,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function confirmImport(req: Request, res: Response, next: NextFunction) {
  try {
    const { entries } = req.body;
    if (!entries || !Array.isArray(entries) || entries.length === 0) {
      api.error(res, "Tasdiqlash uchun ma'lumot yo'q", 400);
      return;
    }

    const results = await importService.confirmImport(req.user!.userId, entries);
    api.created(res, {
      message: `${results.length} ta tranzaksiya import qilindi`,
      data: results,
    });
  } catch (error) {
    next(error);
  }
}
