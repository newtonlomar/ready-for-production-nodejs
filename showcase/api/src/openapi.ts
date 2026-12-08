import {
  apiErrorSchema,
  gateResponseSchema,
  lockerRequestSchema,
  lockerResponseSchema,
  peekResponseSchema,
  popcornResponseSchema,
  readinessResponseSchema,
  ticketRequestSchema,
  turnstilePassResponseSchema,
  ticketResponseSchema,
} from '@rfp-park/shared';
import { z } from 'zod';

type JsonSchema = Record<string, unknown>;

function toSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io }) as JsonSchema;
  void $schema;
  return rest;
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (name: string) => ({ 'application/json': { schema: ref(name) } });
const errorResponse = (description: string) => ({ description, content: json('ApiError') });

const secondsHeader = { schema: { type: 'integer', minimum: 0 } };
const rateLimitHeaders = {
  'RateLimit-Limit': { schema: { type: 'integer' } },
  'RateLimit-Remaining': secondsHeader,
  'RateLimit-Reset': secondsHeader,
};

/** OpenAPI 3.1 document generated from the shared zod contract (JSON Schema 2020-12 is native to 3.1). */
export function buildOpenApiDocument(): JsonSchema {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Ready for Production Park API',
      version: '1.0.0',
      description: 'Contract for the park attractions. Schemas come from @rfp-park/shared.',
    },
    paths: {
      '/health': {
        get: {
          summary: 'Liveness probe',
          responses: {
            '200': {
              description: 'The process is alive',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { status: { const: 'ok' } },
                    required: ['status'],
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/gate': {
        get: {
          summary: 'Main Gate: protocol, TLS and the security headers this API sends',
          responses: { '200': { description: 'Gate report', content: json('GateResponse') } },
        },
      },
      '/ready': {
        get: {
          summary: 'Readiness probe (database and Redis)',
          responses: {
            '200': { description: 'Ready', content: json('ReadinessResponse') },
            '503': { description: 'A dependency is down', content: json('ReadinessResponse') },
          },
        },
      },
      '/api/v1/lockers/me': {
        put: {
          summary: 'Save my locker (car color and nickname)',
          description:
            'Upserts the locker of the visitor in the signed rfp_vid cookie, under Row-Level Security.',
          requestBody: { required: true, content: json('LockerRequest') },
          responses: {
            '200': { description: 'Locker saved', content: json('LockerResponse') },
            '400': errorResponse('Validation failed'),
            '503': errorResponse('Database unavailable'),
          },
        },
        get: {
          summary: 'Open my locker',
          responses: {
            '200': { description: 'My locker', content: json('LockerResponse') },
            '404': errorResponse('No locker yet'),
            '503': errorResponse('Database unavailable'),
          },
        },
      },
      '/api/v1/lockers/peek/{otherVisitorId}': {
        get: {
          summary: "Try to open another visitor's locker",
          description: 'Always empty: Row-Level Security filters rows that are not yours.',
          parameters: [
            {
              name: 'otherVisitorId',
              in: 'path',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': { description: 'Filtered by RLS', content: json('PeekResponse') },
            '400': errorResponse('Invalid id'),
            '503': errorResponse('Database unavailable'),
          },
        },
      },
      '/api/v1/popcorn/leaderboard': {
        get: {
          summary: 'Popcorn Stand: lockers per car color, cached in Redis (cache-aside, TTL 30 s)',
          description:
            'Deliberately slow query (about 1.8 s) so the cache is visible. X-Cache is MISS, HIT or BYPASS (Redis down). Updating a locker discards the cached batch. MISS is limited to 6 per minute per IP; concurrent MISSes share one query (single-flight).',
          responses: {
            '200': {
              description: 'The leaderboard',
              headers: { 'X-Cache': { schema: { enum: ['MISS', 'HIT', 'BYPASS'] } } },
              content: json('PopcornResponse'),
            },
            '429': {
              description: 'Heavy-query budget spent',
              headers: { 'Retry-After': secondsHeader, ...rateLimitHeaders },
              content: json('ApiError'),
            },
            '503': errorResponse('Database unavailable, or a fresh batch is still being made'),
          },
        },
      },
      '/api/v1/turnstile/pass': {
        post: {
          summary: 'Turnstile: pass through (5 per 10 seconds per visitor)',
          description:
            'Redis fixed-window rate limit. Over the limit: 429 with Retry-After and RateLimit-* headers. If Redis is down this route fails closed (503).',
          responses: {
            '200': {
              description: 'Passed',
              headers: rateLimitHeaders,
              content: json('TurnstilePassResponse'),
            },
            '429': {
              description: 'Too many passes',
              headers: { 'Retry-After': secondsHeader, ...rateLimitHeaders },
              content: json('ApiError'),
            },
            '503': errorResponse('Rate limiter unavailable (fails closed)'),
          },
        },
      },
      '/api/v1/tickets': {
        post: {
          summary: 'Ticket Booth: issue a ticket',
          requestBody: { required: true, content: json('TicketRequest') },
          responses: {
            '201': { description: 'Ticket issued', content: json('TicketResponse') },
            '400': errorResponse('Validation failed'),
            '413': errorResponse('Body larger than 16 KB'),
          },
        },
      },
    },
    components: {
      schemas: {
        ApiError: toSchema(apiErrorSchema, 'output'),
        GateResponse: toSchema(gateResponseSchema, 'output'),
        LockerRequest: toSchema(lockerRequestSchema, 'input'),
        LockerResponse: toSchema(lockerResponseSchema, 'output'),
        PeekResponse: toSchema(peekResponseSchema, 'output'),
        PopcornResponse: toSchema(popcornResponseSchema, 'output'),
        ReadinessResponse: toSchema(readinessResponseSchema, 'output'),
        TicketRequest: toSchema(ticketRequestSchema, 'input'),
        TicketResponse: toSchema(ticketResponseSchema, 'output'),
        TurnstilePassResponse: toSchema(turnstilePassResponseSchema, 'output'),
      },
    },
  };
}
