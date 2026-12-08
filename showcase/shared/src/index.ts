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
