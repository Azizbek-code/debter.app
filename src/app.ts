import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import { corsOptions } from './config/cors';
import { generalLimiter } from './middleware/rateLimiter';
import { errorHandler } from './middleware/errorHandler';

// Route imports
import authRoutes from './modules/auth/auth.routes';
import customersRoutes from './modules/customers/customers.routes';
import debtsRoutes from './modules/debts/debts.routes';
import aiRoutes from './modules/ai/ai.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import remindersRoutes from './modules/reminders/reminders.routes';
import settingsRoutes from './modules/settings/settings.routes';
import adminRoutes from './modules/admin/admin.routes';
import subscriptionRoutes from './modules/subscription/subscription.routes';
import debtorRoutes from './modules/debtor-portal/debtor.routes';
import exportRoutes from './modules/export/export.routes';
import importRoutes from './modules/import/import.routes';
import tmaRoutes from './modules/tma/tma.routes';
import encryptionRoutes from './modules/encryption/encryption.routes';
import notificationRoutes from './modules/notifications/notifications.routes';
import installmentsRoutes from './modules/installments/installments.routes';
import reputationRoutes from './modules/reputation/reputation.routes';
import galleryRoutes from './modules/gallery/gallery.routes';
import obligationsRoutes from './modules/obligations/obligations.routes';
import receiptsRoutes from './modules/receipts/receipts.routes';
import currencyRoutes from './modules/currency/currency.routes';
import financesRoutes from './modules/finances/finances.routes';
import { swaggerSpec, swaggerUi } from './config/swagger';
import { setupTelegramBot } from './modules/telegram-bot/bot';

const app = express();
app.set('trust proxy', 1);

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors(corsOptions));

// Apply rate limiter to all routes except Telegram webhook
app.use((req, res, next) => {
  if (req.path === '/api/telegram/webhook') {
    next(); // Skip rate limiter for Telegram webhook
  } else {
    generalLimiter(req, res, next);
  }
});

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static files (uploads)
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Documentation
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/debts', debtsRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reminders', remindersRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/subscription', subscriptionRoutes);
app.use('/api/debtor', debtorRoutes);
app.use('/api/debtors', debtorRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/import', importRoutes);
app.use('/api/tma', tmaRoutes);
app.use('/api/encryption', encryptionRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/installments', installmentsRoutes);
app.use('/api/reputation', reputationRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/obligations', obligationsRoutes);
app.use('/api/receipts', receiptsRoutes);
app.use('/api/currency', currencyRoutes);
app.use('/api/finances', financesRoutes);

// Telegram bot webhook (must be before 404 handler)
setupTelegramBot(app);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint topilmadi' });
});

// Error handler
app.use(errorHandler);

export default app;
