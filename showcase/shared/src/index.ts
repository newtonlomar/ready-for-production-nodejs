import { z } from 'zod';

/** Security headers the gate demo is allowed to report. Anything else is never echoed. */
export const SECURITY_HEADER_NAMES = [
  'content-security-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'origin-agent-cluster',
  'referrer-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-dns-prefetch-control',
  'x-download-options',
  'x-frame-options',
  'x-permitted-cross-domain-policies',
  'x-xss-protection',
] as const;

export const securityHeaderNameSchema = z.enum(SECURITY_HEADER_NAMES);

export const gateResponseSchema = z.object({
  protocol: z.enum(['http', 'https']),
  tlsVersion: z.string().nullable(),
  httpVersion: z.string(),
  headers: z.partialRecord(securityHeaderNameSchema, z.string()),
});
export type GateResponse = z.infer<typeof gateResponseSchema>;

/** Unicode letters (with combining marks), spaces, hyphen, apostrophe and dot. Nothing else. */
const VISITOR_NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M} '.-]*$/u;

export const ticketRequestSchema = z.object({
  visitorName: z
    .string()
    .trim()
    .normalize('NFC')
    .min(2)
    .max(24)
    .regex(VISITOR_NAME_PATTERN, 'Only letters, spaces, hyphens, apostrophes and dots are allowed'),
  rideCount: z.number().int().min(1).max(10),
});
export type TicketRequest = z.infer<typeof ticketRequestSchema>;

export const ticketResponseSchema = z.object({
  id: z.uuid(),
  visitorName: z.string(),
  rideCount: z.number().int(),
  issuedAt: z.iso.datetime(),
});
export type TicketResponse = z.infer<typeof ticketResponseSchema>;

/** Printable text only: no control, format, or unassigned characters. Quotes and SQL are fine (parametrized). */
const NICKNAME_PATTERN = /^[^\p{C}]+$/u;

export const lockerRequestSchema = z.object({
  nickname: z
    .string()
    .trim()
    .normalize('NFC')
    .min(2)
    .max(24)
    .regex(NICKNAME_PATTERN, 'Control characters are not allowed'),
  carColor: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, 'Use a #rrggbb hex color'),
});
export type LockerRequest = z.infer<typeof lockerRequestSchema>;

/** What the lesson shows: the real parametrized SQL, redacted params and the database round-trip time. */
export const lockerDemoSchema = z.object({
  sql: z.string(),
  params: z.array(z.string()),
  dbMs: z.number(),
});
export type LockerDemo = z.infer<typeof lockerDemoSchema>;

export const lockerResponseSchema = z.object({
  nickname: z.string(),
  carColor: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  demo: lockerDemoSchema,
  /** Present on PUT: true when the cached popcorn leaderboard batch was thrown away because data changed. */
  popcornBatchDiscarded: z.boolean().optional(),
});
export type LockerResponse = z.infer<typeof lockerResponseSchema>;

export const peekResponseSchema = z.object({
  found: z.literal(false),
  rowsReturned: z.literal(0),
  code: z.literal('RLS_FILTERED'),
  explanation: z.string(),
  demo: lockerDemoSchema,
});
export type PeekResponse = z.infer<typeof peekResponseSchema>;

/** Public id of the park mascot, whose locker exists but is invisible to every visitor (RLS demo). */
export const PARK_MASCOT_VISITOR_ID = '00000000-0000-4000-8000-00000000c0de';

export const peekParamsSchema = z.object({ otherVisitorId: z.uuid() });

export const popcornEntrySchema = z.object({
  carColor: z.string(),
  lockers: z.number().int().min(0),
});
export type PopcornEntry = z.infer<typeof popcornEntrySchema>;

export const popcornResponseSchema = z.object({
  data: z.array(popcornEntrySchema),
  demo: z.object({
    /** MISS: computed and stored. HIT: served from Redis. BYPASS: Redis unavailable, answered from PostgreSQL. */
    cache: z.enum(['MISS', 'HIT', 'BYPASS']),
    /** Seconds the batch stays fresh (null on BYPASS: nothing is cached). */
    ttlRemainingSeconds: z.number().int().min(0).nullable(),
    /** What the database query cost when the batch was made, so a HIT can show what it saved. */
    sourceMs: z.number(),
    /** This request, end to end. */
    totalMs: z.number(),
    key: z.string(),
  }),
});
export type PopcornResponse = z.infer<typeof popcornResponseSchema>;

export const roleSchema = z.enum(['guest', 'vip']);
export type Role = z.infer<typeof roleSchema>;

/** Lowercase letters, digits and underscore, 3 to 20 characters. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Use 3 to 20 characters: letters, digits and underscore');

/** Length rules and the common-password list live in the API; here only a hard bound for the wire format. */
const passwordInput = z.string().min(1).max(128).normalize('NFKC');

export const registerRequestSchema = z.object({
  username: usernameSchema,
  password: passwordInput,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/** Login accepts any username text: an unknown or malformed name must look exactly like a wrong password. */
export const loginRequestSchema = z.object({
  username: z.string().trim().toLowerCase().max(64),
  password: passwordInput,
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const upgradeRequestSchema = z.object({ password: passwordInput });
export type UpgradeRequest = z.infer<typeof upgradeRequestSchema>;

/** What the lesson shows about how the credential and the session are protected (never real secrets). */
export const wristbandDemoSchema = z.object({
  /** Structure of the stored hash, with salt and key replaced by placeholders. */
  hashFormat: z.string(),
  /** How long hashing or verifying took (scrypt is slow on purpose). */
  hashMs: z.number(),
  sessionTtlSeconds: z.number().int(),
  cookieFlags: z.array(z.string()),
});
export type WristbandDemo = z.infer<typeof wristbandDemoSchema>;

export const wristbandResponseSchema = z.object({
  username: z.string(),
  role: roleSchema,
  demo: wristbandDemoSchema,
});
export type WristbandResponse = z.infer<typeof wristbandResponseSchema>;

export const meResponseSchema = z.object({ username: z.string(), role: roleSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;

export const loungeResponseSchema = z.object({ message: z.string() });
export type LoungeResponse = z.infer<typeof loungeResponseSchema>;

/** Turnstile: 5 passes per 10 seconds per visitor. */
export const TURNSTILE_LIMIT = 5;
export const TURNSTILE_WINDOW_SECONDS = 10;

export const turnstilePassResponseSchema = z.object({
  passed: z.literal(true),
  /** Passes left in the current window. */
  remaining: z.number().int().min(0),
  /** Seconds until the window resets. */
  resetSeconds: z.number().int().min(0),
});
export type TurnstilePassResponse = z.infer<typeof turnstilePassResponseSchema>;

export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'unavailable']),
  checks: z.object({ database: z.enum(['up', 'down']), redis: z.enum(['up', 'down']) }),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

// ---------------------------------------------------------------------------------------------------------------
// Zone 5 (async): the contract between the API and the worker is Redis keys, so the names live here.
// ---------------------------------------------------------------------------------------------------------------

/** Redis Stream of ride jobs, read by the worker through a consumer group. */
export const RIDE_STREAM = 'park:rides';
export const RIDE_GROUP = 'riders';
/** Pub/sub channel of park-wide, anonymous events (Ferris Wheel). */
export const PARK_EVENTS_CHANNEL = 'park:events';
/** Hash (current state, late subscribers read it) and pub/sub channel (live updates) share this name. */
export const rideKey = (rideId: string): string => `ride:${rideId}`;
export const rideChannel = (rideId: string): string => `ride:${rideId}`;
export const RIDE_STATE_TTL_SECONDS = 15 * 60;
export const RIDE_MAX_ATTEMPTS = 3;
/** Backlog above which new rides are refused (503 QUEUE_FULL). */
export const RIDE_QUEUE_CAP = 200;
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';

/** What one entry of the ride stream carries (all values are strings in Redis). */
export const rideJobSchema = z.object({
  rideId: z.uuid(),
  /** Short hash of the visitor id: the worker never needs, or sees, the real id. */
  visitor: z.string().regex(/^[0-9a-f]{16}$/),
  createdAt: z.iso.datetime(),
});
export type RideJob = z.infer<typeof rideJobSchema>;

const rideEventBase = { rideId: z.uuid(), seq: z.number().int().min(1), at: z.iso.datetime() };

/** Status stream of one ride: queued, picked, attempt(s), retry, then done or failed. `seq` orders and dedupes. */
export const rideEventSchema = z.discriminatedUnion('type', [
  z.object({ ...rideEventBase, type: z.literal('queued'), position: z.number().int().min(0) }),
  z.object({ ...rideEventBase, type: z.literal('picked'), workerId: z.string() }),
  z.object({
    ...rideEventBase,
    type: z.literal('attempt'),
    n: z.number().int().min(1),
    ok: z.boolean(),
    reason: z.string().optional(),
  }),
  z.object({ ...rideEventBase, type: z.literal('retry'), delayMs: z.number().int().min(0) }),
  z.object({
    ...rideEventBase,
    type: z.literal('done'),
    result: z.string(),
    durationMs: z.number().int().min(0),
  }),
  z.object({
    ...rideEventBase,
    type: z.literal('failed'),
    reason: z.string(),
    attempts: z.number().int().min(1),
  }),
]);
export type RideEvent = z.infer<typeof rideEventSchema>;
export const isTerminalRideEvent = (event: RideEvent): boolean =>
  event.type === 'done' || event.type === 'failed';

export const rideEnqueueResponseSchema = z.object({
  rideId: z.uuid(),
  /** Approximate place in line (stream length when enqueued). */
  position: z.number().int().min(0),
  /** True when this Idempotency-Key was already used: nothing new was queued. */
  duplicate: z.boolean(),
});
export type RideEnqueueResponse = z.infer<typeof rideEnqueueResponseSchema>;

export const idempotencyKeySchema = z.uuid();

export const parkEventSchema = z.object({
  kind: z.enum(['ride-done', 'locker-saved', 'wristband-issued']),
  at: z.iso.datetime(),
});
export type ParkEvent = z.infer<typeof parkEventSchema>;

export const parkVisitorsSchema = z.object({ online: z.number().int().min(0) });
export type ParkVisitors = z.infer<typeof parkVisitorsSchema>;

export const FLUME_MIN_ROWS = 1_000;
export const FLUME_MAX_ROWS = 50_000;
export const flumeQuerySchema = z.object({
  rows: z.coerce.number().int().min(FLUME_MIN_ROWS).max(FLUME_MAX_ROWS).default(5_000),
  /** Only a label: the SERVER never slows down. The browser decides to read slowly, and the stream reports it. */
  slow: z.enum(['0', '1']).default('0'),
});
export type FlumeQuery = z.infer<typeof flumeQuerySchema>;

/** One NDJSON line of the flume: rows, a stats line every 1000 rows, and one summary at the end. */
export const flumeLineSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('row'),
    id: z.number().int(),
    ts: z.iso.datetime(),
    level: z.enum(['info', 'warn', 'error']),
    message: z.string(),
  }),
  z.object({
    type: z.literal('stats'),
    rowsSent: z.number().int(),
    pausedCount: z.number().int(),
  }),
  z.object({
    type: z.literal('summary'),
    rowsSent: z.number().int(),
    /** Times write() returned false: the kernel/socket buffer was full because the client reads slowly. */
    pausedCount: z.number().int(),
    pausedMs: z.number(),
    slow: z.boolean(),
  }),
]);
export type FlumeLine = z.infer<typeof flumeLineSchema>;

// ---------------------------------------------------------------------------------------------------------------
// Zones 6 and 7: quality and operations stations.
// ---------------------------------------------------------------------------------------------------------------
export { latencySummary, percentile } from './percentile.js';

/** The Safety Inspection: the REAL Jest report produced while this image was built (never run at request time). */
export const inspectionReportSchema = z.object({
  summary: z.object({
    numTotalTests: z.number().int(),
    numPassedTests: z.number().int(),
    numFailedTests: z.number().int(),
    durationMs: z.number(),
    suites: z.array(
      z.object({
        name: z.string(),
        tests: z.array(
          z.object({
            title: z.string(),
            status: z.enum(['passed', 'failed', 'skipped']),
            durationMs: z.number(),
          })
        ),
      })
    ),
  }),
  /** Text of one real test file, shipped as an asset at build time. */
  source: z.object({ name: z.string(), text: z.string() }),
  build: z.object({ gitSha: z.string(), builtAt: z.string(), ciRunUrl: z.string() }),
});
export type InspectionReport = z.infer<typeof inspectionReportSchema>;

/** High Striker: a cheap endpoint to hammer. 60 pings per 30 seconds per visitor (a burst of 50 fits). */
export const STRIKER_LIMIT = 60;
export const STRIKER_WINDOW_SECONDS = 30;

export const strikerPingResponseSchema = z.object({ ok: z.literal(true), at: z.iso.datetime() });
export type StrikerPingResponse = z.infer<typeof strikerPingResponseSchema>;

/** A sanitized request-log line: no headers, no bodies, path only, and only the caller's own. */
export const strikerLogEntrySchema = z.object({
  time: z.iso.datetime(),
  level: z.string(),
  msg: z.string(),
  reqId: z.string(),
  method: z.string(),
  url: z.string(),
  statusCode: z.number().int(),
  responseTimeMs: z.number(),
  visitorTag: z.string(),
});
export type StrikerLogEntry = z.infer<typeof strikerLogEntrySchema>;

export const STRIKER_MAX_REQ_IDS = 50;
export const strikerLogsQuerySchema = z.object({
  reqIds: z
    .string()
    .max(STRIKER_MAX_REQ_IDS * 37)
    .transform((value) =>
      value
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    )
    .pipe(z.array(z.uuid()).min(1).max(STRIKER_MAX_REQ_IDS)),
});

export const strikerLogsResponseSchema = z.object({
  entries: z.array(strikerLogEntrySchema),
  /** Entries currently held by THIS replica (a ring buffer of the last 500). */
  bufferSize: z.number().int(),
  note: z.string(),
});
export type StrikerLogsResponse = z.infer<typeof strikerLogsResponseSchema>;

/** Container Dock: what the running container can tell about itself. Nothing environment-specific or secret. */
export const dockResponseSchema = z.object({
  containerized: z.boolean(),
  hostname: z.string(),
  image: z.object({ tag: z.string(), gitSha: z.string() }),
  uid: z.number().int().nullable(),
  gid: z.number().int().nullable(),
  /** null when it can not be determined. */
  readOnlyRootFs: z.boolean().nullable(),
  nodeVersion: z.string(),
  memoryLimitBytes: z.number().int().nullable(),
  /** CPU limit in cores (cpu.max quota / period), null when unlimited or unknown. */
  cpuLimit: z.number().nullable(),
  /** Text of the Dockerfile this image was built from, shipped at build time. */
  dockerfile: z.string().nullable(),
});
export type DockResponse = z.infer<typeof dockResponseSchema>;

/** Control Tower: a whitelisted view of the cluster. Node names, IPs, env and annotations are never included. */
export const towerPodSchema = z.object({
  name: z.string(),
  app: z.string().nullable(),
  phase: z.string(),
  ready: z.boolean(),
  restarts: z.number().int(),
  ageSeconds: z.number().int(),
});
export const towerDeploymentSchema = z.object({
  name: z.string(),
  desired: z.number().int(),
  available: z.number().int(),
});
export const towerResponseSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('k3s'),
    pods: z.array(towerPodSchema),
    deployments: z.array(towerDeploymentSchema),
    /** True when served from the 5 second Redis cache instead of the Kubernetes API. */
    cached: z.boolean(),
    generatedAt: z.iso.datetime(),
  }),
  z.object({ mode: z.enum(['compose', 'local']), note: z.string() }),
]);
export type TowerResponse = z.infer<typeof towerResponseSchema>;
export type TowerPod = z.infer<typeof towerPodSchema>;
export type TowerDeployment = z.infer<typeof towerDeploymentSchema>;
