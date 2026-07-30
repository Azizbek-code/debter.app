import { Request, Response, NextFunction } from 'express';
import { ReputationService } from './reputation.service';
import * as api from '../../utils/apiResponse';

const reputationService = new ReputationService();

export async function setConsent(req: Request, res: Response, next: NextFunction) {
  try {
    const telegramUser = (req as any).telegramUser;
    if (!telegramUser?.id) {
      return api.unauthorized(res, 'Telegram foydalanuvchi ma\'lumotlari topilmadi');
    }

    const telegramId = telegramUser.id;
    const { consent } = req.body;

    if (consent) {
      const result = await reputationService.giveConsent(telegramId);
      api.success(res, {
        message: 'Reputatsiya dasturiga qo\'shildingiz',
        data: result,
      });
    } else {
      const result = await reputationService.revokeConsent(telegramId);
      api.success(res, {
        message: 'Reputatsiya dasturidan chiqtingiz',
        data: result,
      });
    }
  } catch (error) {
    next(error);
  }
}

export async function getMyReputation(req: Request, res: Response, next: NextFunction) {
  try {
    const telegramUser = (req as any).telegramUser;
    if (!telegramUser?.id) {
      return api.unauthorized(res, 'Telegram foydalanuvchi ma\'lumotlari topilmadi');
    }

    const result = await reputationService.getReputationScore(telegramUser.id);
    api.success(res, { data: result });
  } catch (error) {
    next(error);
  }
}

export async function getMyConsent(req: Request, res: Response, next: NextFunction) {
  try {
    const telegramUser = (req as any).telegramUser;
    if (!telegramUser?.id) {
      return api.unauthorized(res, 'Telegram foydalanuvchi ma\'lumotlari topilmadi');
    }

    const consent = await reputationService.getConsent(telegramUser.id);
    api.success(res, { data: { consent_given: consent } });
  } catch (error) {
    next(error);
  }
}

export async function getReputationByToken(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.params.token as string;
    const result = await reputationService.getReputationByToken(token);
    api.success(res, { data: result });
  } catch (error) {
    next(error);
  }
}
