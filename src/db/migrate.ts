import fs from 'fs';
import path from 'path';
import { pool } from '../config/database';
import { logger } from '../utils/logger';

async function migrate() {
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(migrationsDir).sort();

  for (const file of files) {
    if (!file.endsWith('.sql')) continue;

    const filePath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(filePath, 'utf-8');

    try {
      await pool.query(sql);
      logger.info(`Migration applied: ${file}`);
    } catch (error: any) {
      logger.error(`Migration failed: ${file}`, error);
      throw error;
    }
  }

  logger.info('All migrations applied successfully');
  await pool.end();
}

migrate().catch((error) => {
  logger.error('Migration process failed', error);
  process.exit(1);
});
