import { randomUUID } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import {
  type GateResponse,
  SECURITY_HEADER_NAMES,
  TURNSTILE_LIMIT,
  TURNSTILE_WINDOW_SECONDS,
  type TurnstilePassResponse,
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
import { csrfGuard } from './auth/csrf.js';
import { HashingBusyError } from './auth/password.js';
import { createAuthRouter } from './auth/routes.js';
import { createCoasterRouter } from './coaster/rides.js';
import { createFlumeRouter } from './flume.js';
import { createParkRouter, publishParkEvent } from './park-events.js';
import { sendError } from './http.js';
import { createDocsRouter } from './docs.js';
import { type RedisLike, type RedisStreams, checkRedis } from './redis/client.js';
import { rateLimit, setRateLimitHeaders } from './redis/rate-limit.js';
import { createPopcorn, discardPopcornBatch } from './popcorn.js';
import { visitorIdentity } from './visitor.js';

/** Per-IP budget for all of /api. Generous for people, small for scripts. */
export const GLOBAL_LIMIT = 300;
export const GLOBAL_WINDOW_SECONDS = 60;

/** Per-IP budget for locker writes: each one inserts a row and throws the popcorn cache away. */
export const LOCKER_WRITE_LIMIT = 10;
export const LOCKER_WRITE_WINDOW_SECONDS = 60;

export interface AppDependencies {
  /** Pool for the non-superuser app role. Defaults to one built from DATABASE_URL (lazy: no connection until used). */
  pool?: pg.Pool | undefined;
  /** Redis for cache and rate limits. Optional: without it caching is bypassed and /ready reports it down. */
  redis?: RedisLike | undefined;
  /** Streams, hashes and pub/sub (coaster, ferris wheel). Without it those stations answer 503. */
  streams?: RedisStreams | undefined;
  /** True once the process got SIGTERM: /ready then answers 503 so the Service stops routing here. */
  isShuttingDown?: (() => boolean) | undefined;
}

export function createApp(
  config: Config = loadConfig(),
  dependencies: AppDependencies = {}
): express.Express {
  const app = express();
  const pool =
    dependencies.pool ?? (config.DATABASE_URL ? createPool(config.DATABASE_URL) : undefined);
  const redis = dependencies.redis;
  const streams = dependencies.streams;
  const requirePool = (): pg.Pool => {
    if (!pool) throw new DatabaseUnavailableError();
    return pool;
  };
  const popcorn = createPopcorn({ getPool: requirePool, redis });
  const logger = pino({
    level: config.LOG_LEVEL,
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'req.body.password',
      'body.password',
    ],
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
      exposedHeaders: [
        'X-Request-Id',
        'Server-Timing',
        'X-Cache',
        'Retry-After',
        'RateLimit-Limit',
        'RateLimit-Remaining',
        'RateLimit-Reset',
      ],
      origin(origin, callback) {
        return callback(null, origin === undefined || config.corsOrigins.has(origin));
      },
    })
  );
  // Global per-IP backstop for the whole API, mounted before body parsing and identity so abusive traffic is
  // refused as cheaply as possible. FAIL OPEN: if Redis is down the API keeps serving (the limiter is a
  // protection layer, and an outage of it must not become an outage of everything). Compare the turnstile below.
  app.use(
    '/api',
    rateLimit({
      redis,
      name: 'global',
      limit: GLOBAL_LIMIT,
      windowSeconds: GLOBAL_WINDOW_SECONDS,
      identify: (request) => request.ip ?? 'unknown',
      failure: 'open',
    })
  );
  app.use(express.json({ limit: '16kb', type: 'application/json' }));
  app.use('/api', visitorIdentity(config.cookieSecret));
  app.use('/api', csrfGuard(config.corsOrigins));
  app.use('/api/v1', createAuthRouter({ redis, getPool: requirePool, streams }));
  app.use('/api/v1', createCoasterRouter({ redis, streams }));
  app.use('/api/v1', createParkRouter({ streams }));
  app.use('/api/v1', createFlumeRouter());

  app.use(createDocsRouter());

  app.get('/health', (_request, response) => response.status(200).json({ status: 'ok' }));

  app.get('/ready', async (_request, response) => {
    const [databaseUp, redisUp] = await Promise.all([
      pool ? checkDatabase(pool) : false,
      checkRedis(redis),
    ]);
    const ready = databaseUp && redisUp && !dependencies.isShuttingDown?.();
    // Only which dependency is down is reported: never hosts, errors or versions.
    const body: ReadinessResponse = {
      status: ready ? 'ready' : 'unavailable',
      checks: { database: databaseUp ? 'up' : 'down', redis: redisUp ? 'up' : 'down' },
    };
    return response.status(ready ? 200 : 503).json(body);
  });

  // Keyed by IP, not by visitor: visitor cookies are free to rotate. FAIL OPEN: saving a locker must keep working
  // when Redis is down (the popcorn lesson), and the abuse this stops (throwing the popcorn cache away) needs Redis.
  app.put(
    '/api/v1/lockers/me',
    rateLimit({
      redis,
      name: 'locker-write',
      limit: LOCKER_WRITE_LIMIT,
      windowSeconds: LOCKER_WRITE_WINDOW_SECONDS,
      identify: (request) => request.ip ?? 'unknown',
      failure: 'open',
    }),
    async (request, response) => {
      const input = lockerRequestSchema.parse(request.body);
      const locker = await saveLocker(requirePool(), request.visitorId, input);
      // The leaderboard counts lockers by color, so a saved locker makes the cached batch stale: throw it away.
      const popcornBatchDiscarded = await discardPopcornBatch(redis);
      publishParkEvent(streams, 'locker-saved');
      return response
        .status(200)
        .set('Cache-Control', 'no-store')
        .json({ ...locker, popcornBatchDiscarded });
    }
  );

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

  app.get('/api/v1/popcorn/leaderboard', async (request, response) => {
    const outcome = await popcorn(request.ip ?? 'unknown');
    response.set('Cache-Control', 'no-store');
    if (outcome.kind === 'rate-limited') {
      setRateLimitHeaders(response, outcome.budget);
      response.set('Retry-After', String(outcome.budget.resetSeconds));
      return sendError(response, 429, {
        code: 'POPCORN_BUDGET_EXCEEDED',
        message: `The popcorn machine is cooling down: try again in ${outcome.budget.resetSeconds} seconds`,
      });
    }
    if (outcome.kind === 'busy') {
      response.set('Retry-After', '2');
      return sendError(response, 503, {
        code: 'POPCORN_BUSY',
        message: 'A fresh batch is still popping: try again in a moment',
      });
    }
    return response.status(200).set('X-Cache', outcome.body.demo.cache).json(outcome.body);
  });

  // FAIL CLOSED: the demo IS the limit. If Redis is down we can not count, so the route answers 503 instead of
  // silently letting everyone through (which would also hide the lesson). Keyed by visitor id; someone who
  // discards the cookie gets a new id, which is exactly what the global per-IP limiter above is there to cap.
  app.post(
    '/api/v1/turnstile/pass',
    rateLimit({
      redis,
      name: 'turnstile',
      limit: TURNSTILE_LIMIT,
      windowSeconds: TURNSTILE_WINDOW_SECONDS,
      identify: (request) => request.visitorId,
      failure: 'closed',
    }),
    (_request, response) => {
      const result = response.locals.rateLimit;
      if (!result) throw new Error('Rate limit result missing');
      const body: TurnstilePassResponse = {
        passed: true,
        remaining: result.remaining,
        resetSeconds: result.resetSeconds,
      };
      return response.status(200).set('Cache-Control', 'no-store').json(body);
    }
  );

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
  if (error instanceof HashingBusyError) {
    response.set('Retry-After', '2');
    return sendError(response, 503, {
      code: 'SERVER_BUSY',
      message: 'Too many sign-ins in progress: try again in a moment',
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
  // Other body-parser failures (unsupported encoding or charset -> 415, aborted request -> 400...) are the
  // client's doing: keep their 4xx status but with a generic message, never the parser's own text.
  const status = clientErrorStatus(error);
  if (status !== undefined) {
    request.log.warn({ status, type, requestId: request.id }, 'request refused');
    return sendError(response, status, {
      code: 'BAD_REQUEST',
      message: 'The request could not be processed',
    });
  }
  request.log.error({ err: error, requestId: request.id }, 'request failed');
  sendError(response, 500, { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
};

function clientErrorStatus(error: unknown): number | undefined {
  const { status, statusCode } = (error ?? {}) as { status?: unknown; statusCode?: unknown };
  const value = typeof status === 'number' ? status : statusCode;
  return typeof value === 'number' && Number.isInteger(value) && value >= 400 && value < 500
    ? value
    : undefined;
}

class DatabaseUnavailableError extends Error {}
