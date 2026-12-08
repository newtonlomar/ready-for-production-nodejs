import { Writable } from 'node:stream';
import { describe, expect, it } from '@jest/globals';
import { flumeLineSchema } from '@rfp-park/shared';
import { runFlume } from './flume.js';

/** A consumer that accepts a few bytes at a time and takes its time: write() returns false once its buffer fills. */
function slowWritable(delayMs: number, highWaterMark: number) {
  const chunks: string[] = [];
  const target = new Writable({
    highWaterMark,
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString());
      setTimeout(callback, delayMs);
    },
  });
  return { target, lines: () => chunks.join('').split('\n').filter(Boolean) };
}

describe('log flume backpressure', () => {
  it('pauses when the consumer is slow, and reports it in stats and summary lines', async () => {
    const { target, lines } = slowWritable(1, 512);
    const meter = await runFlume(target, 3_000, true);
    const parsed = lines().map((line) => flumeLineSchema.parse(JSON.parse(line)));
    const rows = parsed.filter((line) => line.type === 'row');
    const stats = parsed.filter((line) => line.type === 'stats');
    const summary = parsed.at(-1);
    expect(rows).toHaveLength(3_000);
    expect(stats).toHaveLength(3); // every 1000 rows
    expect(summary).toMatchObject({ type: 'summary', rowsSent: 3_000, slow: true });
    expect(meter.pausedCount).toBeGreaterThan(0);
    expect(meter.pausedMs).toBeGreaterThan(0);
    expect(summary).toMatchObject({ pausedCount: meter.pausedCount });
    // ids are sequential and nothing was dropped or duplicated
    expect(rows.map((row) => (row.type === 'row' ? row.id : 0))).toEqual(
      Array.from({ length: 3_000 }, (_unused, index) => index + 1)
    );
  }, 30_000);

  it('does not pause for a consumer that keeps up', async () => {
    const sink = new Writable({
      highWaterMark: 10_000_000,
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    const meter = await runFlume(sink, 2_000, false);
    expect(meter.pausedCount).toBe(0);
  });

  it('stops producing when the consumer goes away', async () => {
    const sink = new Writable({
      highWaterMark: 256,
      write(_chunk, _encoding, callback) {
        setTimeout(callback, 5);
      },
    });
    const running = runFlume(sink, 50_000, false);
    setTimeout(() => sink.destroy(), 50);
    await expect(running).rejects.toThrow();
  }, 10_000);
});
