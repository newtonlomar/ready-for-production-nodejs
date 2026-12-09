import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { z } from 'zod';
import { type Config, loadConfig } from './config.js';

const createTodoSchema = z.object({
  title: z.string().trim().min(1).max(120),
});

type Todo = z.infer<typeof createTodoSchema> & { id: string; createdAt: string };

export function createApp(config: Config = loadConfig()): express.Express {
  const app = express();
  const logger = pino({
    level: config.LOG_LEVEL,
    redact: ['req.headers.authorization', 'req.headers.cookie'],
  });
  const todos: Todo[] = [];

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger, genReqId: (request) => request.id ?? randomUUID() }));
  app.use(helmet());
  app.use(express.json({ limit: '100kb', type: 'application/json' }));
  app.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        return callback(null, origin === undefined || config.corsOrigins.has(origin));
      },
    })
  );

  app.get('/health', (_request, response) => response.status(200).json({ status: 'ok' }));

  app.get('/api/v1/todos', (_request, response) => response.status(200).json({ data: todos }));

  app.post('/api/v1/todos', (request, response) => {
    const input = createTodoSchema.parse(request.body);
    const todo: Todo = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
    todos.push(todo);
    return response.status(201).location(`/api/v1/todos/${todo.id}`).json({ data: todo });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const notFoundHandler: RequestHandler = (_request, response) => {
  response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
};

function clientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  const value = typeof status === 'number' ? status : statusCode;
  return Number.isInteger(value) && (value as number) >= 400 && (value as number) < 500
    ? (value as number)
    : undefined;
}

const errorHandler: ErrorRequestHandler = (error, request, response, next) => {
  void next;
  const clientStatus = clientErrorStatus(error);

  if (error instanceof z.ZodError || clientStatus !== undefined) {
    const status = clientStatus ?? 400;
    const isInvalidJson = (error as { type?: unknown }).type === 'entity.parse.failed';
    // Log only the type and status: the message of a body-parser error can echo the request body.
    request.log.warn({ status, errorType: (error as { type?: unknown }).type }, 'request rejected');
    const { code, message } =
      error instanceof z.ZodError
        ? { code: 'VALIDATION_ERROR', message: 'Request validation failed' }
        : isInvalidJson
          ? { code: 'INVALID_JSON', message: 'Request body is not valid JSON' }
          : status === 413
            ? { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large' }
            : { code: 'BAD_REQUEST', message: 'Request could not be processed' };
    response.status(status).json({ error: { code, message } });
    return;
  }

  request.log.error({ err: error, requestId: request.id }, 'request failed');
  response.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
  });
};
