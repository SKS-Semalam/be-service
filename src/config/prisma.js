const { PrismaClient } = require('@prisma/client');
const { withRetry } = require('../utils/retry');

const globalForPrisma = globalThis;

const TRANSIENT_DB_ERROR_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024']);
const SAFE_RETRY_READ_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

function isTransientDbError(err) {
  if (!err || typeof err !== 'object') return false;
  if (typeof err.code === 'string' && TRANSIENT_DB_ERROR_CODES.has(err.code)) {
    return true;
  }
  return err.name === 'PrismaClientInitializationError';
}

function withTransientDbRetry(fn, delaysMs = [500, 1000, 2000]) {
  return withRetry(fn, {
    delaysMs,
    shouldRetry: isTransientDbError,
  });
}

function createPrismaClient() {
  const basePrisma = new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  // Preserve unproxied PrismaClient in test mode so vi.spyOn(prisma.model, ...) works directly
  if (process.env.NODE_ENV === 'test') {
    return basePrisma;
  }

  return basePrisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (SAFE_RETRY_READ_OPS.has(operation)) {
            return withTransientDbRetry(() => query(args));
          }
          return query(args);
        },
      },
    },
  });
}

/**
 * Singleton PrismaClient v6 instance for Supabase PostgreSQL.
 */
const prisma = globalForPrisma.__prisma || createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__prisma = prisma;
}

/**
 * Warms up the database connection pool at startup without crashing boot if DB is waking up.
 */
async function warmupPrisma() {
  try {
    await withTransientDbRetry(() => prisma.$queryRaw`SELECT 1`, [500, 1500, 3000]);
  } catch (err) {
    console.warn('Database warm-up warning (will retry on request):', err.message);
  }
}

module.exports = {
  prisma,
  TRANSIENT_DB_ERROR_CODES,
  isTransientDbError,
  withTransientDbRetry,
  warmupPrisma,
};
