import { Request, Response, NextFunction } from 'express';
import { NotificationsService } from './notifications.service';
import * as api from '../../utils/apiResponse';
import { env } from '../../config/env';

const service = new NotificationsService();

export class NotificationsController {
  async registerDevice(req: Request, res: Response, next: NextFunction) {
    try {
      const { fcm_token, platform } = req.body;
      const userId = (req as any).user.id;

      if (!fcm_token || !platform) {
        return api.error(res, 'fcm_token va platform majburiy', 400);
      }

      if (!['android', 'ios', 'web'].includes(platform)) {
        return api.error(res, "platform 'android', 'ios' yoki 'web' bo'lishi kerak", 400);
      }

      const result = await service.registerDevice(userId, fcm_token, platform);

      api.success(res, { message: 'Qurilma muvaffaqiyatli ro\'yxatdan o\'tkazildi', data: result });
    } catch (error) {
      next(error);
    }
  }

  async unregisterDevice(req: Request, res: Response, next: NextFunction) {
    try {
      const { fcm_token } = req.body;
      const userId = (req as any).user.id;

      if (!fcm_token) {
        return api.error(res, 'fcm_token majburiy', 400);
      }

      await service.removeDevice(userId, fcm_token);

      api.success(res, { message: 'Qurilma muvaffaqiyatli o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }

  async testNotification(req: Request, res: Response, next: NextFunction) {
    try {
      if (env.NODE_ENV === 'production') {
        return api.error(res, 'Test bildirishnomasi faqat development muhitida ishlaydi', 403);
      }

      const userId = (req as any).user.id;

      const result = await service.sendPushNotification(
        userId,
        'Test bildirishnomasi',
        'Bu test bildirishnomasi. Push notification ishlayapti!',
        { type: 'test' }
      );

      api.success(res, { message: 'Test bildirishnomasi yuborildi', data: result });
    } catch (error) {
      next(error);
    }
  }
}
