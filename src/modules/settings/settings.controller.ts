import { Request, Response, NextFunction } from 'express';
import { SettingsService } from './settings.service';
import * as api from '../../utils/apiResponse';

const settingsService = new SettingsService();

export class SettingsController {
  async getProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await settingsService.getFullProfile(req.user!.userId);
      api.success(res, { data: profile });
    } catch (error) {
      next(error);
    }
  }

  async updatePreferences(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await settingsService.updatePreferences(req.user!.userId, req.body);
      api.success(res, { message: 'Sozlamalar yangilandi', data: profile });
    } catch (error) {
      next(error);
    }
  }

  async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { current_password, new_password } = req.body;
      await settingsService.changePassword(req.user!.userId, current_password, new_password);
      api.success(res, { message: 'Parol muvaffaqiyatli o\'zgartirildi' });
    } catch (error) {
      next(error);
    }
  }

  async uploadLogo(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        api.error(res, 'Logo fayl yuklang', 400);
        return;
      }
      const result = await settingsService.updateLogo(req.user!.userId, `/uploads/${req.file.filename}`);
      api.success(res, { message: 'Logo yangilandi', data: result });
    } catch (error) {
      next(error);
    }
  }
}
