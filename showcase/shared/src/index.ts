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

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
