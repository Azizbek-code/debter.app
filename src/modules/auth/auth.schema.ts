import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email('Noto\'g\'ri email format'),
  password: z.string().min(8, 'Parol kamida 8 ta belgi bo\'lishi kerak'),
  full_name: z.string().min(2, 'Ism kamida 2 ta belgi bo\'lishi kerak'),
  phone: z.string().optional(),
  role: z.enum(['shop_owner', 'cashier', 'manager']).default('shop_owner'),
  language: z.string().default('uz'),
});

export const loginSchema = z.object({
  email: z.string().email('Noto\'g\'ri email format'),
  password: z.string().min(1, 'Parol kiritilishi kerak'),
});

export const refreshTokenSchema = z.object({
  refresh_token: z.string().min(1, 'Refresh token kiritilishi kerak'),
});

export const otpRequestSchema = z.object({
  email: z.string().email('Noto\'g\'ri email format'),
});

export const otpVerifySchema = z.object({
  email: z.string().email('Noto\'g\'ri email format'),
  code: z.string().length(6, 'Kod 6 ta raqamdan iborat bo\'lishi kerak'),
});

export const updateProfileSchema = z.object({
  full_name: z.string().min(2).optional(),
  phone: z.string().optional(),
  language: z.string().optional(),
  business_name: z.string().optional(),
  tax_number: z.string().optional(),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Joriy parol kiritilishi kerak'),
  new_password: z.string().min(8, 'Yangi parol kamida 8 ta belgi bo\'lishi kerak'),
});

export const resetPasswordRequestSchema = z.object({
  email: z.string().email('Noto\'g\'ri email format'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  new_password: z.string().min(8, 'Yangi parol kamida 8 ta belgi bo\'lishi kerak'),
});

export const telegramLoginSchema = z.object({
  id: z.number(),
  first_name: z.string(),
  last_name: z.string().optional(),
  username: z.string().optional(),
  photo_url: z.string().optional(),
  auth_date: z.number(),
  hash: z.string(),
});

export const phoneRegisterSchema = z.object({
  phone: z.string().min(9, 'Telefon raqam kamida 9 ta raqam bo\'lishi kerak'),
  full_name: z.string().min(2, 'Ism kamida 2 ta belgi bo\'lishi kerak'),
  password: z.string().min(8).optional(),
  role: z.enum(['shop_owner', 'cashier', 'manager']).default('shop_owner'),
  language: z.string().default('uz'),
});

export const phoneConfirmSchema = z.object({
  phone: z.string().min(9, 'Telefon raqam kamida 9 ta raqam bo\'lishi kerak'),
  code: z.string().length(6, 'Kod 6 ta raqamdan iborat bo\'lishi kerak'),
  full_name: z.string().min(2, 'Ism kamida 2 ta belgi bo\'lishi kerak'),
  password: z.string().min(8).optional(),
  role: z.enum(['shop_owner', 'cashier', 'manager']).default('shop_owner'),
  language: z.string().default('uz'),
});

export const phoneOtpRequestSchema = z.object({
  phone: z.string().min(9, 'Telefon raqam kamida 9 ta raqam bo\'lishi kerak'),
});

export const phoneOtpVerifySchema = z.object({
  phone: z.string().min(9, 'Telefon raqam kamida 9 ta raqam bo\'lishi kerak'),
  code: z.string().length(6, 'Kod 6 ta raqamdan iborat bo\'lishi kerak'),
});
