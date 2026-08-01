import { Request, Response, NextFunction } from 'express';
import { AuthService } from './auth.service';
import * as api from '../../utils/apiResponse';

const authService = new AuthService();

export class AuthController {
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.register(req.body);
      api.created(res, { message: 'Ro\'yxatdan o\'tish muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body;
      const result = await authService.login(email, password);
      api.success(res, { message: 'Kirish muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }

  async refreshToken(req: Request, res: Response, next: NextFunction) {
    try {
      const { refresh_token } = req.body;
      const tokens = await authService.refreshToken(refresh_token);
      api.success(res, { message: 'Token yangilandi', data: tokens });
    } catch (error) {
      next(error);
    }
  }

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      await authService.logout(req.user!.userId);
      api.success(res, { message: 'Chiqish muvaffaqiyatli' });
    } catch (error) {
      next(error);
    }
  }

  async requestOTP(req: Request, res: Response, next: NextFunction) {
    try {
      await authService.requestOTP(req.body.email);
      api.success(res, { message: 'Tasdiqlash kodi yuborildi' });
    } catch (error) {
      next(error);
    }
  }

  async verifyOTP(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, code } = req.body;
      const result = await authService.verifyOTPCode(email, code);
      api.success(res, { message: 'Tasdiqlash muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }

  async telegramLogin(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.telegramLogin(req.body);
      api.success(res, { message: 'Telegram orqali kirish muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }

  async getProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await authService.getProfile(req.user!.userId);
      api.success(res, { data: profile });
    } catch (error) {
      next(error);
    }
  }

  async updateProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await authService.updateProfile(req.user!.userId, req.body);
      api.success(res, { message: 'Profil yangilandi', data: profile });
    } catch (error) {
      next(error);
    }
  }

  async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { current_password, new_password } = req.body;
      await authService.changePassword(req.user!.userId, current_password, new_password);
      api.success(res, { message: 'Parol o\'zgartirildi' });
    } catch (error) {
      next(error);
    }
  }

  async requestPasswordReset(req: Request, res: Response, next: NextFunction) {
    try {
      await authService.requestPasswordReset(req.body.email);
      api.success(res, { message: 'Parolni tiklash havolasi yuborildi' });
    } catch (error) {
      next(error);
    }
  }

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { token, new_password } = req.body;
      await authService.resetPassword(token, new_password);
      api.success(res, { message: 'Parol muvaffaqiyatli tiklandi' });
    } catch (error) {
      next(error);
    }
  }

  async phoneRegister(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.registerWithPhone(req.body);
      api.success(res, { message: result.message, data: result });
    } catch (error) {
      next(error);
    }
  }

  async phoneConfirm(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.confirmPhoneRegistration(req.body);
      api.created(res, { message: 'Ro\'yxatdan o\'tish muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }

  async requestPhoneOTP(req: Request, res: Response, next: NextFunction) {
    try {
      await authService.requestPhoneOTP(req.body.phone);
      api.success(res, { message: 'Tasdiqlash kodi SMS orqali yuborildi' });
    } catch (error) {
      next(error);
    }
  }

  async verifyPhoneOTP(req: Request, res: Response, next: NextFunction) {
    try {
      const { phone, code } = req.body;
      const result = await authService.verifyPhoneOTPCode(phone, code);
      api.success(res, { message: 'Kirish muvaffaqiyatli', data: result });
    } catch (error) {
      next(error);
    }
  }
}
