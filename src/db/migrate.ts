import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { ensureAdmin } from './seed-admin';

const pool = new Pool({
  connectionString: env.DIRECT_URL || env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 30000,
});

async function migrate() {
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(migrationsDir).sort().filter((file) => file.endsWith('.sql'));

  // Create tracking table if it doesn't exist
  await pool.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  );

  const applied = await pool.query('SELECT filename FROM schema_migrations');
  const appliedSet = new Set<string>(applied.rows.map((row) => row.filename));
  const schemaState = await pool.query(
    `SELECT to_regclass('public.profiles') IS NOT NULL AS has_profiles,
            to_regclass('public.subscription_plans') IS NOT NULL AS has_subscription_plans,
            EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'profiles'
                AND column_name = 'encryption_enabled'
            ) AS has_encryption_flag`
  );

  // If tracking was just introduced on an already-migrated database, mark all
  // existing migration files as applied so they are not re-run destructively.
  if (appliedSet.size === 0) {
    const tables = await pool.query(
      `SELECT COUNT(*) FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name <> 'schema_migrations'`
    );
    if (parseInt(tables.rows[0].count) > 0) {
      const legacyMigrations = files.filter((file) => file === '001_initial.sql');
      for (const file of legacyMigrations) {
        await pool.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING',
          [file]
        );
        appliedSet.add(file);
      }
      logger.info('Existing database detected — marked initial schema as baseline');
    }
  }

  if (schemaState.rows[0].has_profiles && !schemaState.rows[0].has_subscription_plans
      && appliedSet.has('002_subscriptions_and_debtor_portal.sql')) {
    await pool.query("DELETE FROM schema_migrations WHERE filename <> '001_initial.sql'");
    for (const filename of appliedSet) {
      if (filename !== '001_initial.sql') appliedSet.delete(filename);
    }
    appliedSet.add('001_initial.sql');
    await pool.query(
      `INSERT INTO schema_migrations (filename) VALUES ('001_initial.sql') ON CONFLICT DO NOTHING`
    );
    logger.warn('Missing subscription schema detected — reapplying migrations after 001');
  } else if (schemaState.rows[0].has_subscription_plans && !schemaState.rows[0].has_encryption_flag
      && appliedSet.has('008_server_side_encryption.sql')) {
    await pool.query(
      "DELETE FROM schema_migrations WHERE filename >= '008_server_side_encryption.sql'"
    );
    for (const filename of appliedSet) {
      if (filename >= '008_server_side_encryption.sql') appliedSet.delete(filename);
    }
    logger.warn('Missing encryption schema detected — reapplying migrations from 008');
  }

  for (const file of files) {
    if (appliedSet.has(file)) {
      logger.info(`Skipping (already applied): ${file}`);
      continue;
    }

    const filePath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(filePath, 'utf-8');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      logger.info(`Migration applied: ${file}`);
    } catch (error: any) {
      await client.query('ROLLBACK');
      logger.error(`Migration failed: ${file}`, error);
      throw error;
    } finally {
      client.release();
    }
  }

  logger.info('All migrations applied successfully');

  await ensureAdmin();
  logger.info('Admin ensured');

  await pool.end();
}

migrate().catch((error) => {
  logger.error('Migration process failed', error);
  process.exit(1);
});
