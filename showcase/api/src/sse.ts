import type { Request, Response } from 'express';

/** Same helper as examples/06-realtime: one named event, JSON data, blank line terminator. */
export function sseEvent(event: string, data: unknown, id?: string | number): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(event)) throw new Error('Invalid event name');
  // JSON.stringify never emits a raw newline, so the data can not break out of its `data:` line.
  return `${id === undefined ? '' : `id: ${String(id).replace(/[\r\n]/g, '')}\n`}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A comment line: ignored by EventSource, keeps proxies and load balancers from closing an idle connection. */
export const sseHeartbeat = ': heartbeat\n\n';
/** Reconnect delay suggested to the browser. */
export const SSE_RETRY_MS = 3_000;
export const SSE_HEARTBEAT_MS = 15_000;
/** A stream older than this is closed by the server; EventSource reconnects by itself. Bounds leaked or abusive sockets. */
export const SSE_MAX_LIFETIME_MS = 15 * 60_000;

/** Per-key open-connection counter for caps (per visitor, per IP). Never goes below zero, deletes empty keys. */
export class OpenCounter {
  private readonly counts = new Map<string, number>();
  count(key: string): number {
    return this.counts.get(key) ?? 0;
  }
  increment(key: string): void {
    this.counts.set(key, this.count(key) + 1);
  }
  decrement(key: string): void {
    const next = this.count(key) - 1;
    if (next <= 0) this.counts.delete(key);
    else this.counts.set(key, next);
  }
}

export interface SseStream {
  send(event: string, data: unknown, id?: string | number): void;
  /** Ends the response and runs the cleanup once. */
  close(): void;
  readonly closed: boolean;
}

/**
 * Opens a Server-Sent Events response. `no-transform` + `X-Accel-Buffering: no` stop proxies (Caddy, nginx) from
 * buffering the stream; the heartbeat keeps it alive; `onClose` runs exactly once whether the client went away or
 * the server closed, so timers and subscriptions never leak.
 */
export function openSse(
  request: Request,
  response: Response,
  onClose: () => void,
  heartbeatMs: number = SSE_HEARTBEAT_MS,
  maxLifetimeMs: number = SSE_MAX_LIFETIME_MS
): SseStream {
  response.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  response.flushHeaders();
  response.write(`retry: ${SSE_RETRY_MS}\n\n`);

  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed) response.write(sseHeartbeat);
  }, heartbeatMs);
  const lifetime = setTimeout(() => close(), maxLifetimeMs);
  lifetime.unref();
  const close = (): void => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    onClose();
    if (!response.writableEnded) response.end();
  };
  request.on('close', close);
  response.on('close', close);
  return {
    send(event, data, id) {
      if (!closed) response.write(sseEvent(event, data, id));
    },
    close,
    get closed() {
      return closed;
    },
  };
}
