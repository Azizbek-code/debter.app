import app from './app';
import { env } from './config/env';
import { pool } from './config/database';
import { logger } from './utils/logger';
import { startScheduler } from './modules/scheduler/scheduler';
import { ensureAdmin } from './db/seed-admin';
import { runUpdateNotifier } from './modules/telegram-bot/updateNotifier';

const PORT = parseInt(env.PORT);

async function start() {
  try {
    // Test database connection
    await pool.query('SELECT NOW()');
    logger.info('Database connected successfully');

    app.listen(PORT, '0.0.0.0', () => {
      logger.info(`Server running on port ${PORT} in ${env.NODE_ENV} mode`);
      logger.info(`Accessible at http://0.0.0.0:${PORT}`);

      // Start cron scheduler after server is running
      startScheduler();

      // Ensure an admin profile always exists
      ensureAdmin().catch((error) =>
        logger.error('Failed to ensure admin profile', error)
      );

      // Notify bot users once per new app version (production only)
      if (env.NODE_ENV === 'production') {
        runUpdateNotifier();
      }
    });
  } catch (error) {
    logger.error('Failed to start server', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await pool.end();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  await pool.end();
  process.exit(0);
});

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason);
});

start();
