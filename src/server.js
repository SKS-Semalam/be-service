const { env, validateEnv } = require('./config/env');
const { prisma, warmupPrisma } = require('./config/prisma');
const { createApp } = require('./app');

validateEnv();

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`GO Saudagar Back-End running on port ${env.port} (${env.nodeEnv})`);
  console.log(`API Prefix: ${env.apiPrefix} | Swagger: http://localhost:${env.port}/api-docs`);
  warmupPrisma();
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`Received ${signal}, shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error('Forced shutdown after 10s timeout.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  server.close(async () => {
    try {
      await prisma.$disconnect();
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
