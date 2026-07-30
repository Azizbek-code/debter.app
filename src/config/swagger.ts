import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Debter AI API',
      version: '1.0.0',
      description: 'AI-powered debt tracking API for small shops and market vendors',
      contact: {
        name: 'Debter AI Team',
      },
    },
    servers: [
      {
        url: 'http://localhost:3000',
        description: 'Development server',
      },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT access token',
        },
        TMAAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'x-telegram-init-data',
          description: 'Telegram Mini App initData',
        },
      },
    },
    tags: [
      { name: 'Auth', description: 'Authentication endpoints' },
      { name: 'Customers', description: 'Customer management' },
      { name: 'Debts', description: 'Debt and payment tracking' },
      { name: 'AI', description: 'AI-powered features' },
      { name: 'Reminders', description: 'Payment reminders' },
      { name: 'Dashboard', description: 'Dashboard statistics' },
      { name: 'TMA', description: 'Telegram Mini App endpoints' },
      { name: 'Encryption', description: 'End-to-end encryption' },
      { name: 'Subscription', description: 'Subscription management' },
      { name: 'Admin', description: 'Admin panel endpoints' },
    ],
  },
  apis: ['./src/docs/*.ts', './src/modules/**/*.routes.ts'],
};

const swaggerSpec = swaggerJsdoc(options);

export { swaggerSpec, swaggerUi };
