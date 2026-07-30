import { Request, Response, NextFunction } from 'express';
import { EncryptionService } from './encryption.service';
import * as api from '../../utils/apiResponse';

const encryptionService = new EncryptionService();

export class EncryptionController {
  async storeKeys(req: Request, res: Response, next: NextFunction) {
    try {
      const { public_key_jwk, encrypted_private_key, key_version } = req.body;
      const result = await encryptionService.storePublicKey(
        req.user!.userId,
        public_key_jwk,
        encrypted_private_key,
        key_version
      );
      api.created(res, { message: 'Kalitlar saqlandi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async getKeys(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await encryptionService.getPublicKey(req.user!.userId);
      if (!result) {
        api.notFound(res, 'Kalitlar topilmadi');
        return;
      }
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async recoverKeys(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await encryptionService.recoverKeys(req.user!.userId);
      if (!result) {
        api.notFound(res, 'Tiklash uchun kalitlar topilmadi');
        return;
      }
      api.success(res, { message: 'Kalitlar muvaffaqiyatli tiklandi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async storeEncryptedTransaction(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await encryptionService.storeEncryptedTransaction(
        req.user!.userId,
        req.body
      );
      api.created(res, { message: 'Shifrlangan tranzaksiya saqlandi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async getEncryptedTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const { customer_id } = req.query as { customer_id?: string };
      const result = await encryptionService.getEncryptedTransactions(
        req.user!.userId,
        customer_id
      );
      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }
}
