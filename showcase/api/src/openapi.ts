import {
  flumeLineSchema,
  parkEventSchema,
  parkVisitorsSchema,
  rideEnqueueResponseSchema,
  rideEventSchema,
  loginRequestSchema,
  loungeResponseSchema,
  meResponseSchema,
  registerRequestSchema,
  upgradeRequestSchema,
  wristbandResponseSchema,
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
      '/api/v1/wristband/register': {
        post: {
          summary: 'Wristband Station: register (guest wristband) and start a session',
          description:
            'Password 12 to 128 characters, not common, not containing the username. Hashed with scrypt. Sets the HttpOnly rfp_sid session cookie. Needs an allowed Origin (CSRF). Fails closed (503) when Redis is down.',
          requestBody: { required: true, content: json('RegisterRequest') },
          responses: {
            '201': { description: 'Registered', content: json('WristbandResponse') },
            '400': errorResponse('Validation failed or weak password'),
            '403': errorResponse('CSRF_REJECTED'),
            '409': errorResponse('Username taken'),
            '429': errorResponse('Too many attempts'),
            '503': errorResponse('Sign-in unavailable'),
          },
        },
      },
      '/api/v1/wristband/login': {
        post: {
          summary: 'Log in. Wrong user and wrong password are indistinguishable',
          description:
            'Limited to 5 attempts per 15 minutes per IP and username, 20 per IP. A new session id is issued.',
          requestBody: { required: true, content: json('LoginRequest') },
          responses: {
            '200': { description: 'Logged in', content: json('WristbandResponse') },
            '401': errorResponse('INVALID_CREDENTIALS'),
            '403': errorResponse('CSRF_REJECTED'),
            '429': errorResponse('Too many attempts'),
            '503': errorResponse('Sign-in unavailable'),
          },
        },
      },
      '/api/v1/wristband/logout': {
        post: {
          summary: 'Log out: the session is deleted server side',
          responses: {
            '204': { description: 'Logged out' },
            '403': errorResponse('CSRF_REJECTED'),
            '503': errorResponse('Sign-in unavailable'),
          },
        },
      },
      '/api/v1/wristband/me': {
        get: {
          summary: 'Who am I',
          responses: {
            '200': { description: 'Current wristband', content: json('MeResponse') },
            '401': errorResponse('Not signed in'),
            '503': errorResponse('Sign-in unavailable'),
          },
        },
      },
      '/api/v1/wristband/upgrade': {
        post: {
          summary: 'Upgrade to a VIP wristband (re-enter the password); the session id is rotated',
          requestBody: { required: true, content: json('UpgradeRequest') },
          responses: {
            '200': { description: 'Upgraded', content: json('WristbandResponse') },
            '401': errorResponse('Not signed in, or wrong password'),
            '403': errorResponse('CSRF_REJECTED'),
            '429': errorResponse('Too many attempts'),
          },
        },
      },
      '/api/v1/vip/lounge': {
        get: {
          summary: 'VIP lounge: 401 without a session, 403 for guests, 200 for VIPs',
          responses: {
            '200': { description: 'Welcome', content: json('LoungeResponse') },
            '401': errorResponse('Not signed in'),
            '403': errorResponse('Guests are not allowed'),
          },
        },
      },
      '/api/v1/coaster/rides': {
        post: {
          summary: 'Roller Coaster: queue a ride (Redis Stream), safe to retry',
          description:
            'Requires an Idempotency-Key header (UUID). Repeating a key returns the same rideId with duplicate=true and queues nothing. Limited to 5 rides per minute per visitor; 503 QUEUE_FULL with Retry-After when the line is longer than 200.',
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '202': { description: 'Queued', content: json('RideEnqueueResponse') },
            '400': errorResponse('Missing or malformed Idempotency-Key'),
            '429': errorResponse('Too many rides'),
            '503': errorResponse('QUEUE_FULL or queue unavailable'),
          },
        },
      },
      '/api/v1/coaster/rides/{rideId}/events': {
        get: {
          summary:
            'Ride status as Server-Sent Events: queued, picked, attempt, retry, done or failed',
          description:
            'Event names are the RideEvent type; each data line is a RideEvent JSON with a seq. Heartbeat comment every 15 s, retry: 3000, closes after done or failed. The current state is sent first. At most 3 streams per visitor and one per ride.',
          parameters: [
            {
              name: 'rideId',
              in: 'path',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': {
              description: 'Event stream',
              content: { 'text/event-stream': { schema: ref('RideEvent') } },
            },
            '404': errorResponse('No such ride (or not yours)'),
            '429': errorResponse('Too many open streams'),
            '503': errorResponse('Unavailable'),
          },
        },
      },
      '/api/v1/park/events': {
        get: {
          summary: 'Ferris Wheel: park-wide events as Server-Sent Events',
          description:
            'Event `visitors` (ParkVisitors) every 5 s, counted across replicas, and event `event` (ParkEvent: kind and time only, no personal data). One stream per visitor; 503 when the replica holds 500 streams.',
          responses: {
            '200': {
              description: 'Event stream',
              content: { 'text/event-stream': { schema: ref('ParkEvent') } },
            },
            '503': errorResponse('Unavailable or full'),
          },
        },
      },
      '/api/v1/flume': {
        get: {
          summary: 'Log Flume: stream rows as NDJSON and report real backpressure',
          description:
            'Each line is a FlumeLine. Rows are produced only as fast as the client reads them: the final summary line says how many times the server had to pause. One flume per visitor at a time.',
          parameters: [
            {
              name: 'rows',
              in: 'query',
              schema: { type: 'integer', minimum: 1000, maximum: 50000, default: 5000 },
            },
            { name: 'slow', in: 'query', schema: { enum: ['0', '1'], default: '0' } },
          ],
          responses: {
            '200': {
              description: 'NDJSON stream',
              content: { 'application/x-ndjson': { schema: ref('FlumeLine') } },
            },
            '400': errorResponse('Invalid query'),
            '429': errorResponse('A flume is already running'),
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
        LoginRequest: toSchema(loginRequestSchema, 'input'),
        LoungeResponse: toSchema(loungeResponseSchema, 'output'),
        MeResponse: toSchema(meResponseSchema, 'output'),
        RegisterRequest: toSchema(registerRequestSchema, 'input'),
        UpgradeRequest: toSchema(upgradeRequestSchema, 'input'),
        WristbandResponse: toSchema(wristbandResponseSchema, 'output'),
        FlumeLine: toSchema(flumeLineSchema, 'output'),
        ParkEvent: toSchema(parkEventSchema, 'output'),
        ParkVisitors: toSchema(parkVisitorsSchema, 'output'),
        RideEnqueueResponse: toSchema(rideEnqueueResponseSchema, 'output'),
        RideEvent: toSchema(rideEventSchema, 'output'),
        ReadinessResponse: toSchema(readinessResponseSchema, 'output'),
        TicketRequest: toSchema(ticketRequestSchema, 'input'),
        TicketResponse: toSchema(ticketResponseSchema, 'output'),
        TurnstilePassResponse: toSchema(turnstilePassResponseSchema, 'output'),
      },
    },
  };
}
