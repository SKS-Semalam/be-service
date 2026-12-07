const { env, validateEnv } = require('./config/env');
const { prisma } = require('./config/prisma');
const { createApp } = require('./app');

validateEnv();

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`GO Saudagar Back-End running on port ${env.port} (${env.nodeEnv})`);
  console.log(`API Prefix: ${env.apiPrefix} | Swagger: http://localhost:${env.port}/api-docs`);
});

async function shutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
