import { randomUUID } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import {
  type ApiError,
  type GateResponse,
  SECURITY_HEADER_NAMES,
  type TicketResponse,
  ticketRequestSchema,
} from '@rfp-park/shared';
import cors from 'cors';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { z } from 'zod';
import { type Config, loadConfig } from './config.js';
import { createDocsRouter } from './docs.js';
import { visitorIdentity } from './visitor.js';

export function createApp(config: Config = loadConfig()): express.Express {
  const app = express();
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
