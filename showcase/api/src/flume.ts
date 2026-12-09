import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { type FlumeLine, flumeQuerySchema } from '@rfp-park/shared';
import { Router } from 'express';
import { sendError } from './http.js';
import { OpenCounter } from './sse.js';

/** Shared between the sink (which measures) and the transform (which reports). */
export interface FlumeMeter {
  rowsSent: number;
  /** Times `write()` returned false and the pipeline had to wait for `drain`. */
  pausedCount: number;
  pausedMs: number;
}

const LEVELS = ['info', 'warn', 'error'] as const;
const WORDS = ['splash', 'ripple', 'current', 'eddy', 'cascade', 'drift', 'whirl', 'surge'];

/** Pulls rows on demand: `read()` is only called while downstream has room, so a slow client slows production. */
export function rowSource(total: number): Readable {
  let next = 0;
  return new Readable({
    objectMode: true,
    highWaterMark: 16,
    read() {
      // Push a small batch; returning from read() while the buffer is full is how Readable honors backpressure.
      for (let index = 0; index < 16 && next < total; index += 1, next += 1) {
        const level = LEVELS[next % 7 === 0 ? 2 : next % 3 === 0 ? 1 : 0] ?? 'info';
        const word = WORDS[next % WORDS.length];
        const line: FlumeLine = {
          type: 'row',
          id: next + 1,
          ts: new Date(1_700_000_000_000 + next * 250).toISOString(),
          level,
          // Padded so 50,000 rows are ~12 MB: far more than socket buffers can absorb, so a slow client MUST pause us.
          message: `log flume ${word} ${'~'.repeat(160 + (next % 40))}`,
        };
        if (!this.push(line)) {
          next += 1;
          return;
        }
      }
      if (next >= total) this.push(null);
    },
  });
}

/** Rows to NDJSON lines, plus a `stats` line every 1000 rows with the pauses measured so far. */
export function ndjsonTransform(meter: FlumeMeter): Transform {
  let seen = 0;
  return new Transform({
    writableObjectMode: true,
    transform(row: FlumeLine, _encoding, callback) {
      seen += 1;
      let out = `${JSON.stringify(row)}\n`;
      if (seen % 1_000 === 0) {
        const stats: FlumeLine = { type: 'stats', rowsSent: seen, pausedCount: meter.pausedCount };
        out += `${JSON.stringify(stats)}\n`;
      }
      callback(null, out);
    },
  });
}

/**
 * Writes into `target` and measures REAL backpressure: when `target.write()` returns false its buffer is full
 * (the consumer is slow), so we stop and wait for `drain` before accepting the next chunk. Anything upstream then
 * waits too, all the way back to `rowSource`. Nothing here sleeps or throttles: pauses come only from the client.
 */
export function meteredSink(
  target: NodeJS.WritableStream & { writableEnded?: boolean },
  meter: FlumeMeter,
  total: number,
  slow: boolean
): Writable {
  return new Writable({
    // Each chunk is one line (or two with stats); count rows by their number of newlines minus stats lines.
    write(chunk: Buffer | string, _encoding, callback) {
      const text = chunk.toString();
      meter.rowsSent += text.split('\n').filter((line) => line.startsWith('{"type":"row"')).length;
      if (target.write(text)) return callback();
      meter.pausedCount += 1;
      const startedAt = performance.now();
      const onDrain = (): void => {
        cleanup();
        meter.pausedMs += performance.now() - startedAt;
        callback();
      };
      const onClose = (): void => {
        cleanup();
        callback(new Error('client went away'));
      };
      const cleanup = (): void => {
        target.removeListener('drain', onDrain);
        target.removeListener('close', onClose);
      };
      target.once('drain', onDrain);
      target.once('close', onClose);
    },
    final(callback) {
      const summary: FlumeLine = {
        type: 'summary',
        rowsSent: Math.min(meter.rowsSent, total),
        pausedCount: meter.pausedCount,
        pausedMs: Math.round(meter.pausedMs),
        slow,
      };
      target.write(`${JSON.stringify(summary)}\n`);
      target.end();
      callback();
    },
  });
}

/** Runs the whole flume into `target`. Resolves when the summary is written, rejects if the client disconnects. */
export async function runFlume(
  target: NodeJS.WritableStream,
  total: number,
  slow: boolean
): Promise<FlumeMeter> {
  const meter: FlumeMeter = { rowsSent: 0, pausedCount: 0, pausedMs: 0 };
  // pipeline wires errors and cleanup: if any stage fails or the sink is destroyed, every stage is destroyed.
  await pipeline(rowSource(total), ndjsonTransform(meter), meteredSink(target, meter, total, slow));
  return meter;
}

export const MAX_FLUMES_PER_VISITOR = 1;
/** Per client IP: the visitor cookie is free to rotate. Generous for shared NAT. */
export const MAX_FLUMES_PER_IP = 2;

export function createFlumeRouter(): Router {
  const router = Router();
  const byVisitor = new OpenCounter();
  const byIp = new OpenCounter();

  router.get('/flume', async (request, response) => {
    const query = flumeQuerySchema.parse(request.query);
    const ip = request.ip ?? 'unknown';
    if (
      byVisitor.count(request.visitorId) >= MAX_FLUMES_PER_VISITOR ||
      byIp.count(ip) >= MAX_FLUMES_PER_IP
    ) {
      return sendError(response, 429, {
        code: 'FLUME_BUSY',
        message:
          'You already have a flume running (or too many from your network): finish or close one first',
      });
    }
    byVisitor.increment(request.visitorId);
    byIp.increment(ip);
    response.status(200).set({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.flushHeaders();
    try {
      await runFlume(response, query.rows, query.slow === '1');
    } catch {
      // Client disconnected mid-stream: pipeline already tore everything down. Nothing to send.
      response.destroy();
    } finally {
      byVisitor.decrement(request.visitorId);
      byIp.decrement(ip);
    }
  });

  return router;
}
