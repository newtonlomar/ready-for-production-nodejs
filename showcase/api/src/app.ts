import { randomUUID } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import {
  type ApiError,
  type GateResponse,
  SECURITY_HEADER_NAMES,
  type PeekResponse,
  type ReadinessResponse,
  type TicketResponse,
  lockerRequestSchema,
  peekParamsSchema,
  ticketRequestSchema,
} from '@rfp-park/shared';
import cors from 'cors';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { z } from 'zod';
import { type Config, loadConfig } from './config.js';
import type pg from 'pg';
import { checkDatabase, findLocker, peekLocker, saveLocker } from './db/lockers.js';
import { createPool } from './db/pool.js';
import { createDocsRouter } from './docs.js';
import { type RedisLike, checkRedis } from './redis/client.js';
import { visitorIdentity } from './visitor.js';

export interface AppDependencies {
  /** Pool for the non-superuser app role. Defaults to one built from DATABASE_URL (lazy: no connection until used). */
  pool?: pg.Pool | undefined;
  /** Redis for cache and rate limits. Optional: without it caching is bypassed and /ready reports it down. */
  redis?: RedisLike | undefined;
}

export function createApp(
  config: Config = loadConfig(),
  dependencies: AppDependencies = {}
): express.Express {
  const app = express();
  const pool =
    dependencies.pool ?? (config.DATABASE_URL ? createPool(config.DATABASE_URL) : undefined);
  const redis = dependencies.redis;
  const requirePool = (): pg.Pool => {
    if (!pool) throw new DatabaseUnavailableError();
    return pool;
  };
  const logger = pino({
    level: config.LOG_LEVEL,
    redact: ['req.headers.authorization', 'req.headers.cookie'],
  });
  // In-memory store: enough for Zone 1. Zone 2 replaces it with PostgreSQL.
  // Bounded so a public endpoint cannot grow memory without limit.
  const MAX_TICKETS = 200;
  const tickets: TicketResponse[] = [];

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(serverTiming);
  app.use(
    pinoHttp({
      logger,
      // Never trust a client-supplied id: it ends up in logs and in a response header.
      genReqId: (_request, response) => {
        const id = randomUUID();
        response.setHeader('X-Request-Id', id);
        return id;
      },
    })
  );
  app.use(helmet());
  app.use(
    cors({
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'Server-Timing'],
      origin(origin, callback) {
        return callback(null, origin === undefined || config.corsOrigins.has(origin));
      },
    })
  );
  app.use(express.json({ limit: '16kb', type: 'application/json' }));
  app.use('/api', visitorIdentity(config.cookieSecret));

  app.use(createDocsRouter());

  app.get('/health', (_request, response) => response.status(200).json({ status: 'ok' }));

  app.get('/ready', async (_request, response) => {
    const [databaseUp, redisUp] = await Promise.all([
      pool ? checkDatabase(pool) : false,
      checkRedis(redis),
    ]);
    const ready = databaseUp && redisUp;
    // Only which dependency is down is reported: never hosts, errors or versions.
    const body: ReadinessResponse = {
      status: ready ? 'ready' : 'unavailable',
      checks: { database: databaseUp ? 'up' : 'down', redis: redisUp ? 'up' : 'down' },
    };
    return response.status(ready ? 200 : 503).json(body);
  });

  app.put('/api/v1/lockers/me', async (request, response) => {
    const input = lockerRequestSchema.parse(request.body);
    const locker = await saveLocker(requirePool(), request.visitorId, input);
    return response.status(200).set('Cache-Control', 'no-store').json(locker);
  });

  app.get('/api/v1/lockers/me', async (request, response) => {
    const locker = await findLocker(requirePool(), request.visitorId);
    response.set('Cache-Control', 'no-store');
    if (!locker) {
      return sendError(response, 404, {
        code: 'LOCKER_NOT_FOUND',
        message: 'You have no locker yet',
      });
    }
    return response.status(200).json(locker);
  });

  // Runs the same SELECT for someone else's id under YOUR RLS context. Postgres filters the row out;
  // the response never contains anything about the other visitor, whether or not their locker exists.
  app.get('/api/v1/lockers/peek/:otherVisitorId', async (request, response) => {
    const { otherVisitorId } = peekParamsSchema.parse(request.params);
    if (otherVisitorId === request.visitorId) {
      return sendError(response, 400, {
        code: 'OWN_LOCKER',
        message: 'That is your own id: use GET /api/v1/lockers/me',
      });
    }
    const { rowsReturned, demo } = await peekLocker(
      requirePool(),
      request.visitorId,
      otherVisitorId
    );
    // RLS can only ever return the caller's own rows, so a foreign id always yields zero. Fail closed otherwise.
    if (rowsReturned !== 0) throw new Error('Row-Level Security did not filter a foreign locker');
    const body: PeekResponse = {
      found: false,
      rowsReturned: 0,
      code: 'RLS_FILTERED',
      explanation:
        "Row-Level Security limits every query to the rows whose visitor_id matches your key (app.visitor_id), so another visitor's locker is invisible to you, even if it exists.",
      demo,
    };
    return response.status(200).set('Cache-Control', 'no-store').json(body);
  });

  app.get('/api/v1/gate', (request, response) => {
    // Report what THIS API sent (helmet ran above), read back from the response. Never echo request headers.
    const sent = response.getHeaders();
    const headers: GateResponse['headers'] = {};
    for (const name of SECURITY_HEADER_NAMES) {
      const value = sent[name];
      if (value !== undefined) headers[name] = String(value);
    }
    const body: GateResponse = {
      protocol: request.protocol === 'https' ? 'https' : 'http',
      tlsVersion: (request.socket as Partial<TLSSocket>).getProtocol?.() ?? null,
      httpVersion: request.httpVersion,
      headers,
    };
    return response.status(200).json(body);
  });

  app.post('/api/v1/tickets', (request, response) => {
    const input = ticketRequestSchema.parse(request.body);
    const ticket: TicketResponse = {
      id: randomUUID(),
      visitorName: input.visitorName,
      rideCount: input.rideCount,
      issuedAt: new Date().toISOString(),
    };
    tickets.push(ticket);
    if (tickets.length > MAX_TICKETS) tickets.shift();
    return response.status(201).location(`/api/v1/tickets/${ticket.id}`).json(ticket);
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

/** Adds `Server-Timing: app;dur=<ms>` right before headers are flushed, on every response. */
const serverTiming: RequestHandler = (_request, response, next) => {
  const start = performance.now();
  const writeHead = response.writeHead.bind(response) as (...args: unknown[]) => typeof response;
  response.writeHead = ((...args: unknown[]) => {
    if (!response.headersSent) {
      response.setHeader('Server-Timing', `app;dur=${(performance.now() - start).toFixed(1)}`);
    }
    return writeHead(...args);
  }) as typeof response.writeHead;
  next();
};

function sendError(response: express.Response, status: number, error: ApiError['error']): void {
  response.status(status).json({ error } satisfies ApiError);
}

const notFoundHandler: RequestHandler = (_request, response) => {
  sendError(response, 404, { code: 'NOT_FOUND', message: 'Route not found' });
};

const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
  void next;
  if (response.headersSent) {
    request.socket.destroy();
    return;
  }
  if (error instanceof z.ZodError) {
    return sendError(response, 400, {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  if (error instanceof DatabaseUnavailableError) {
    return sendError(response, 503, {
      code: 'DATABASE_UNAVAILABLE',
      message: 'The database is not configured',
    });
  }
  const type = (error as { type?: unknown } | null)?.type;
  if (type === 'entity.too.large') {
    return sendError(response, 413, {
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large',
    });
  }
  if (type === 'entity.parse.failed') {
    return sendError(response, 400, {
      code: 'INVALID_JSON',
      message: 'Request body is not valid JSON',
    });
  }
  request.log.error({ err: error, requestId: request.id }, 'request failed');
  sendError(response, 500, { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
};

class DatabaseUnavailableError extends Error {}
