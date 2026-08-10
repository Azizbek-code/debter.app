import { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import * as api from '../../utils/apiResponse';
import { ReceiptsService } from './receipts.service';

const receiptsService = new ReceiptsService();

export class ReceiptsController {
  /**
   * Store a generated receipt PNG and return a publicly reachable URL.
   * Used for Scenario B (unlinked customer): the TMA opens a Telegram/WhatsApp
   * share link with this URL so the recipient sees the receipt as a link preview.
   */
  async upload(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        return api.error(res, 'Chek rasmi majburiy', 400);
      }
      const url = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
      api.success(res, { data: { url } });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Deliver a receipt PNG straight to a linked customer via the Telegram bot.
   * Used for Scenario A (is_linked = true).
   */
  async sendReceipt(req: Request, res: Response, next: NextFunction) {
    let filePath: string | undefined;
    try {
      const { customer_id, message } = req.body;
      if (!customer_id) {
        return api.error(res, 'customer_id majburiy', 400);
      }
      if (!req.file) {
        return api.error(res, 'Chek rasmi majburiy', 400);
      }

      filePath = req.file.path;
      const photo = fs.readFileSync(filePath);
      const result = await receiptsService.sendReceipt(req.user!.userId, customer_id, message, photo);

      api.success(res, { message: 'Eslatma va chek yuborildi', data: result });
    } catch (error) {
      next(error);
    } finally {
      if (filePath) {
        fs.unlink(filePath, () => {});
      }
    }
  }
}
