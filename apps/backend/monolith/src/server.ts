import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import RedisStore from 'rate-limit-redis';
import { Redis } from 'ioredis';
import { getEnv } from '@faltu/utils/env';
import { logger } from '@faltu/utils/logger';
import { expressAuth } from '@faltu/utils/auth';
import { AppError } from '@faltu/utils/error';
import { prisma } from '@faltu/db';
import { orderRoutes } from '@faltu/modules/order';
import { paymentRoutes } from '@faltu/modules/payment';
import { dispatchRoutes } from '@faltu/modules/dispatch';
import { inventoryRoutes } from '@faltu/modules/inventory';
import { pickerRoutes } from '@faltu/modules/picker';
import { notificationRoutes } from '@faltu/modules/notification';
import { userRoutes } from '@faltu/modules/user';
import { catalogRoutes } from '@faltu/modules/catalog';
import type { Request, Response, NextFunction } from 'express';

const env = getEnv();
const app = express();
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

app.use(helmet());
app.use(cors({ origin: env.API_URL, methods: ['GET', 'POST', 'PATCH', 'DELETE'] }));
app.use(compression());
app.use(express.json({ limit: '1mb' }));

app.use((req: Request, _res: Response, next: NextFunction) => {
  const id = (req.headers['x-request-id'] as string) ?? crypto.randomUUID();
  req.headers['x-request-id'] = id;
  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    logger.info({
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      duration: Date.now() - start,
      requestId: req.headers['x-request-id'],
    });
  });
  next();
});

app.use(expressAuth);

const limiter = rateLimit({
  windowMs: 60_000,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  store:
    redis.status === 'ready'
      ? new RedisStore({
          sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<number | string>,
        })
      : undefined,
});

app.use(limiter);

app.get('/health', async (_req: Request, res: Response) => {
  const checks: Record<string, string> = {};
  let healthy = true;

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks['database'] = 'ok';
  } catch {
    checks['database'] = 'error';
    healthy = false;
  }

  try {
    await redis.ping();
    checks['redis'] = 'ok';
  } catch {
    checks['redis'] = 'error';
    healthy = false;
  }

  checks['uptime'] = String(process.uptime());

  if (!healthy) {
    res.status(503).json({ status: 'degraded', checks });
    return;
  }
  res.json({ status: 'ok', checks });
});

app.use('/orders', orderRoutes);
app.use('/payments', paymentRoutes);
app.use('/dispatch', dispatchRoutes);
app.use('/inventory', inventoryRoutes);
app.use('/picker', pickerRoutes);
app.use('/notifications', notificationRoutes);
app.use('/users', userRoutes);
app.use('/catalog', catalogRoutes);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    logger.warn({ err }, 'Application error');
    res.status(err.statusCode).json(err.toJson());
    return;
  }
  logger.error({ err }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'werone monolith started');
});

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutdown signal received');
  server.close(() => {
    void Promise.all([prisma.$disconnect(), redis.quit()]).finally(() => {
      logger.info('Connections closed');
      process.exit(0);
    });
  });
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled rejection');
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});
