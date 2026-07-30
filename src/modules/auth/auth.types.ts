export interface Profile {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  role: 'shop_owner' | 'admin' | 'cashier' | 'manager';
  language: string;
  business_name: string | null;
  logo_url: string | null;
  tax_number: string | null;
  telegram_id: string | null;
  currency: string;
  theme: string;
  is_active: boolean;
  refresh_token: string | null;
  password_reset_token: string | null;
  password_reset_expires: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
}

export interface TelegramLoginData {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}
