import {
  apiErrorSchema,
  gateResponseSchema,
  loungeResponseSchema,
  meResponseSchema,
  wristbandResponseSchema,
  lockerResponseSchema,
  peekResponseSchema,
  popcornResponseSchema,
  turnstilePassResponseSchema,
  ticketResponseSchema,
  type ApiError,
  type GateResponse,
  type LockerResponse,
  type LoungeResponse,
  type MeResponse,
  type WristbandResponse,
  type PeekResponse,
  type PopcornResponse,
  type TurnstilePassResponse,
  type TicketResponse,
} from '@rfp-park/shared';

export const REQUEST_TIMEOUT_MS = 8000;

export type ClientErrorCode = 'network' | 'timeout' | 'invalid_response';
export type ApiErrorBody = ApiError['error'] | { code: ClientErrorCode; message: string };

interface Meta {
  method: string;
  path: string;
  /** HTTP status, or 0 when no response arrived. */
  status: number;
  /** Round trip measured in the browser with performance.now(). */
  ms: number;
  requestId: string | null;
  /** Duration reported by the server in the Server-Timing header, when present. */
  serverMs: number | null;
  /** Response headers the lessons show (lower-case names), when present. */
  headers: Record<string, string>;
  /** Parsed JSON body exactly as received (untrusted), for display. */
  body: unknown;
  /** Request body sent, for display. */
  sent: unknown;
}

export type ApiResult<T> =
  (Meta & { ok: true; data: T }) | (Meta & { ok: false; error: ApiErrorBody });

interface Parser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

export interface OpenApiDocument {
  paths: Record<string, Record<string, { summary?: string }>>;
}

const openApiParser: Parser<OpenApiDocument> = {
  safeParse(input) {
    if (typeof input !== 'object' || input === null) return { success: false };
    const rawPaths = (input as { paths?: unknown }).paths;
    if (typeof rawPaths !== 'object' || rawPaths === null) return { success: false };
    const paths: OpenApiDocument['paths'] = {};
    for (const [path, item] of Object.entries(rawPaths)) {
      if (typeof item !== 'object' || item === null) continue;
      const methods: Record<string, { summary?: string }> = {};
      for (const [method, operation] of Object.entries(item)) {
        if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
        const summary = (operation as { summary?: unknown } | null)?.summary;
        methods[method] = typeof summary === 'string' ? { summary } : {};
      }
      paths[path] = methods;
    }
    return { success: true, data: { paths } };
  },
};

/** First `dur` found in a Server-Timing header, in milliseconds. */
export function parseServerTiming(header: string | null): number | null {
  if (!header) return null;
  const match = /dur=(\d+(?:\.\d+)?)/.exec(header);
  return match?.[1] === undefined ? null : Number(match[1]);
}

const emptyParser: Parser<null> = { safeParse: () => ({ success: true, data: null }) };

const SHOWN_HEADERS = [
  'x-cache',
  'retry-after',
  'ratelimit-limit',
  'ratelimit-remaining',
  'ratelimit-reset',
];

function pickHeaders(headers: Headers): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of SHOWN_HEADERS) {
    const value = headers.get(name);
    if (value !== null) picked[name] = value;
  }
  return picked;
}

export interface ApiClient {
  gate(): Promise<ApiResult<GateResponse>>;
  /** Takes unknown on purpose: the demo sends invalid tickets to show validation. */
  createTicket(body: unknown): Promise<ApiResult<TicketResponse>>;
  openapi(): Promise<ApiResult<OpenApiDocument>>;
  /** Saves (or updates) the visitor's locker. Takes unknown so the demo can send hostile text on purpose. */
  putLocker(body: unknown): Promise<ApiResult<LockerResponse>>;
  getLocker(): Promise<ApiResult<LockerResponse>>;
  popcornLeaderboard(): Promise<ApiResult<PopcornResponse>>;
  wristbandRegister(body: unknown): Promise<ApiResult<WristbandResponse>>;
  wristbandLogin(body: unknown): Promise<ApiResult<WristbandResponse>>;
  wristbandLogout(): Promise<ApiResult<null>>;
  wristbandMe(): Promise<ApiResult<MeResponse>>;
  wristbandUpgrade(body: unknown): Promise<ApiResult<WristbandResponse>>;
  vipLounge(): Promise<ApiResult<LoungeResponse>>;
  turnstilePass(): Promise<ApiResult<TurnstilePassResponse>>;
  /** Asks for ANOTHER visitor's locker: Row-Level Security always answers with zero rows. */
  peekLocker(otherVisitorId: string): Promise<ApiResult<PeekResponse>>;
  /** "METHOD /path" pairs the visitor has called so far. */
  used(): ReadonlySet<string>;
}

export function createApiClient(baseUrl = ''): ApiClient {
  const used = new Set<string>();

  async function request<T>(
    method: string,
    path: string,
    parser: Parser<T>,
    body?: unknown
  ): Promise<ApiResult<T>> {
    used.add(`${method} ${path}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const started = performance.now();
    const base = { method, path, sent: body ?? null };
    const failure = (code: ClientErrorCode, message: string): ApiResult<T> => ({
      ...base,
      ok: false,
      status: 0,
      ms: performance.now() - started,
      requestId: null,
      serverMs: null,
      headers: {},
      body: null,
      error: { code, message },
    });

    try {
      const response = await fetch(baseUrl + path, {
        method,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      const ms = performance.now() - started;
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      const meta = {
        ...base,
        status: response.status,
        ms,
        requestId: response.headers.get('X-Request-Id'),
        serverMs: parseServerTiming(response.headers.get('Server-Timing')),
        headers: pickHeaders(response.headers),
        body: json,
      };

      if (response.ok) {
        const parsed = parser.safeParse(json);
        return parsed.success
          ? { ...meta, ok: true, data: parsed.data }
          : {
              ...meta,
              ok: false,
              error: { code: 'invalid_response', message: 'invalid_response' },
            };
      }
      const parsedError = apiErrorSchema.safeParse(json);
      return {
        ...meta,
        ok: false,
        error: parsedError.success
          ? parsedError.data.error
          : { code: 'invalid_response', message: `HTTP ${response.status}` },
      };
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === 'AbortError';
      return aborted ? failure('timeout', 'timeout') : failure('network', 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    gate: () => request('GET', '/api/v1/gate', gateResponseSchema),
    createTicket: (body) => request('POST', '/api/v1/tickets', ticketResponseSchema, body),
    openapi: () => request('GET', '/openapi.json', openApiParser),
    putLocker: (body) => request('PUT', '/api/v1/lockers/me', lockerResponseSchema, body),
    getLocker: () => request('GET', '/api/v1/lockers/me', lockerResponseSchema),
    wristbandRegister: (body) =>
      request('POST', '/api/v1/wristband/register', wristbandResponseSchema, body),
    wristbandLogin: (body) =>
      request('POST', '/api/v1/wristband/login', wristbandResponseSchema, body),
    wristbandLogout: () => request('POST', '/api/v1/wristband/logout', emptyParser, {}),
    wristbandMe: () => request('GET', '/api/v1/wristband/me', meResponseSchema),
    wristbandUpgrade: (body) =>
      request('POST', '/api/v1/wristband/upgrade', wristbandResponseSchema, body),
    vipLounge: () => request('GET', '/api/v1/vip/lounge', loungeResponseSchema),
    popcornLeaderboard: () => request('GET', '/api/v1/popcorn/leaderboard', popcornResponseSchema),
    turnstilePass: () => request('POST', '/api/v1/turnstile/pass', turnstilePassResponseSchema, {}),
    peekLocker: (id) =>
      request('GET', `/api/v1/lockers/peek/${encodeURIComponent(id)}`, peekResponseSchema),
    used: () => used,
  };
}
