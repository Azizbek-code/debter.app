import crypto from 'crypto';
import { env } from '../config/env';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const ENCODING: BufferEncoding = 'base64';

function getMasterKey(): Buffer {
  const key = env.ENCRYPTION_MASTER_KEY;
  if (!key || key.length < 64) {
    throw new Error('ENCRYPTION_MASTER_KEY must be a 64-char hex string (256-bit)');
  }
  return Buffer.from(key, 'hex');
}

function deriveUserKey(userId: string): Buffer {
  const masterKey = getMasterKey();
  return crypto.createHmac('sha256', masterKey)
    .update(`debter:user:${userId}`)
    .digest();
}

export function encrypt(plaintext: string, userId: string): string {
  if (!plaintext) return plaintext;

  const key = deriveUserKey(userId);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Format: iv:authTag:ciphertext (all base64)
  return `enc:${iv.toString(ENCODING)}:${authTag.toString(ENCODING)}:${encrypted.toString(ENCODING)}`;
}

export function decrypt(ciphertext: string, userId: string): string {
  if (!ciphertext) return ciphertext;
  if (!ciphertext.startsWith('enc:')) return ciphertext; // plaintext passthrough

  const parts = ciphertext.split(':');
  if (parts.length !== 4) return ciphertext; // malformed, return as-is

  const [, ivB64, authTagB64, dataB64] = parts;
  const key = deriveUserKey(userId);
  const iv = Buffer.from(ivB64, ENCODING);
  const authTag = Buffer.from(authTagB64, ENCODING);
  const encrypted = Buffer.from(dataB64, ENCODING);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function encryptNumber(value: number, userId: string): string {
  return encrypt(String(value), userId);
}

export function decryptNumber(ciphertext: string, userId: string): number {
  const plain = decrypt(ciphertext, userId);
  return parseFloat(plain);
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith('enc:');
}

export interface EncryptableTransaction {
  amount: number;
  description?: string | null;
}

export interface EncryptableCustomer {
  name: string;
  phone?: string | null;
  email?: string | null;
  business_info?: string | null;
  notes?: string | null;
}

export function encryptTransaction(data: EncryptableTransaction, userId: string): { amount_encrypted: string; description_encrypted: string | null } {
  return {
    amount_encrypted: encryptNumber(data.amount, userId),
    description_encrypted: data.description ? encrypt(data.description, userId) : null,
  };
}

export function decryptTransaction(row: any, userId: string): any {
  const result = { ...row };
  if (isEncrypted(row.amount_encrypted)) {
    result.amount = decryptNumber(row.amount_encrypted, userId);
    result.description = row.description_encrypted ? decrypt(row.description_encrypted, userId) : row.description;
  }
  return result;
}

export function encryptCustomer(data: EncryptableCustomer, userId: string): {
  name_encrypted: string;
  phone_encrypted: string | null;
  email_encrypted: string | null;
  business_info_encrypted: string | null;
  notes_encrypted: string | null;
} {
  return {
    name_encrypted: encrypt(data.name, userId),
    phone_encrypted: data.phone ? encrypt(data.phone, userId) : null,
    email_encrypted: data.email ? encrypt(data.email, userId) : null,
    business_info_encrypted: data.business_info ? encrypt(data.business_info, userId) : null,
    notes_encrypted: data.notes ? encrypt(data.notes, userId) : null,
  };
}

export function decryptCustomer(row: any, userId: string): any {
  const result = { ...row };
  if (isEncrypted(row.name_encrypted)) {
    result.name = decrypt(row.name_encrypted, userId);
    result.phone = row.phone_encrypted ? decrypt(row.phone_encrypted, userId) : row.phone;
    result.email = row.email_encrypted ? decrypt(row.email_encrypted, userId) : row.email;
    result.business_info = row.business_info_encrypted ? decrypt(row.business_info_encrypted, userId) : row.business_info;
    result.notes = row.notes_encrypted ? decrypt(row.notes_encrypted, userId) : row.notes;
  }
  return result;
}

export function decryptRows<T>(rows: any[], userId: string, type: 'transaction' | 'customer'): T[] {
  const fn = type === 'transaction' ? decryptTransaction : decryptCustomer;
  return rows.map(row => fn(row, userId));
}
