const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');

const { env } = require('./config/env');
const { requestIdMiddleware } = require('./middlewares/requestId');
const { errorHandler } = require('./middlewares/errorHandler');
const { NotFoundError, ForbiddenError } = require('./utils/errors');
const { swaggerSpec } = require('./docs/swagger');

const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const itemsRoutes = require('./routes/items.routes');
const ordersRoutes = require('./routes/orders.routes');
const exportRoutes = require('./routes/export.routes');
const webhookRoutes = require('./routes/webhook.routes');

function createApp() {
  const app = express();

  // Trust proxy for Render / Cloudflare reverse proxy rate limiting
  app.set('trust proxy', 1);

  app.use(requestIdMiddleware);
  app.use(helmet());

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(
    cors((req, callback) => {
      const host = req.get('host');
      const selfOrigins = host ? [`http://${host}`, `https://${host}`] : [];

      callback(null, {
        origin: (origin, originCallback) => {
          const normalized = origin ? origin.replace(/\/+$/, '') : '';
          if (
            !origin ||
            allowedOrigins.includes('*') ||
            allowedOrigins.includes(normalized) ||
            selfOrigins.includes(normalized)
          ) {
            return originCallback(null, true);
          }
          return originCallback(new ForbiddenError('Origin tidak diizinkan oleh CORS.'));
        },
        credentials: true,
      });
    })
  );

  // Capture rawBody for Meta WhatsApp X-Hub-Signature-256 verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  // Interactive API Documentation (Checklist D27 / API_CONTRACT 11)
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  // WhatsApp Cloud API Webhook
  app.use('/webhook', webhookRoutes);

  // Mount Dashboard REST API on primary prefix (/api/v1) and /api alias
  const apiRouter = express.Router();
  apiRouter.use('/health', healthRoutes);
  apiRouter.use('/auth', authRoutes);
  apiRouter.use('/items', itemsRoutes);
  apiRouter.use('/orders', ordersRoutes);
  apiRouter.use('/export', exportRoutes);

  app.use(env.apiPrefix, apiRouter);
  if (env.apiPrefix !== '/api') {
    app.use('/api', apiRouter);
  }

  // 404 fallback
  app.use((req, res, next) => {
    next(new NotFoundError(`Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`));
  });

  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
