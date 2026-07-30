import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: parseInt(env.SMTP_PORT),
  secure: parseInt(env.SMTP_PORT) === 465,
  auth: {
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
  },
});

export async function sendOTPEmail(to: string, code: string): Promise<void> {
  try {
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to,
      subject: 'Debter App - Tasdiqlash kodi',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 400px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #333;">Tasdiqlash kodi</h2>
          <p>Sizning tasdiqlash kodingiz:</p>
          <div style="background: #f4f4f4; padding: 15px; text-align: center; font-size: 32px; font-weight: bold; letter-spacing: 8px; border-radius: 8px;">
            ${code}
          </div>
          <p style="color: #666; font-size: 14px; margin-top: 15px;">
            Bu kod 5 daqiqa ichida amal qiladi. Agar siz bu so'rovni yubormagan bo'lsangiz, bu xabarni e'tiborsiz qoldiring.
          </p>
        </div>
      `,
    });
    logger.info(`OTP email sent to ${to}`);
  } catch (error) {
    logger.error('Failed to send OTP email', error);
    throw new Error('Email yuborishda xatolik');
  }
}

export async function sendPasswordResetEmail(to: string, resetToken: string): Promise<void> {
  const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${resetToken}`;
  try {
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to,
      subject: 'Debter App - Parolni tiklash',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 400px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #333;">Parolni tiklash</h2>
          <p>Parolingizni tiklash uchun quyidagi havolaga bosing:</p>
          <a href="${resetUrl}" style="display: inline-block; background: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; margin: 15px 0;">
            Parolni tiklash
          </a>
          <p style="color: #666; font-size: 14px;">
            Bu havola 1 soat ichida amal qiladi.
          </p>
        </div>
      `,
    });
    logger.info(`Password reset email sent to ${to}`);
  } catch (error) {
    logger.error('Failed to send password reset email', error);
    throw new Error('Email yuborishda xatolik');
  }
}
