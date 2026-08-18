import { Pool, PoolClient } from 'pg';
import { env } from './env';
import { logger } from '../utils/logger';

// Simple pool configuration without DNS resolution
// We'll handle IPv4/IPv6 issues at the connection level if needed
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 50, // Increased for Supabase (higher connection limit)
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  logger.error('Unexpected database pool error', err);
});

export async function query(text: string, params?: any[]) {
  const start = Date.now();
  const result = await pool.query(text, params);
  const duration = Date.now() - start;
  if (duration > 1000) {
    logger.warn(`Slow query (${duration}ms): ${text.substring(0, 100)}`);
  }
  return result;
}

export async function getClient() {
  const client = await pool.connect();
  return client;
}

export async function transaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}