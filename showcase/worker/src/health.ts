import { type Server, createServer } from 'node:http';

export interface HealthOptions {
  host: string;
  port: number;
  /** Liveness: is the consumer loop still turning? */
  alive(): boolean;
  /** Readiness: can we reach Redis? */
  ready(): Promise<boolean>;
}

/**
 * Tiny probe server. Liveness (`/health`) fails when the consumer loop stalled, so the kubelet restarts a stuck
 * worker; readiness (`/ready`) reflects Redis. Nothing else is served and nothing about the system is revealed.
 */
export function createHealthServer(options: HealthOptions): Server {
  return createServer((request, response) => {
    void (async () => {
      const respond = (status: number, body: object): void => {
        response.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        response.end(JSON.stringify(body));
      };
      if (request.method !== 'GET') return respond(405, { status: 'method not allowed' });
      if (request.url === '/health') {
        return options.alive()
          ? respond(200, { status: 'ok' })
          : respond(503, { status: 'stalled' });
      }
      if (request.url === '/ready') {
        const ready = await options.ready().catch(() => false);
        return respond(ready ? 200 : 503, { status: ready ? 'ready' : 'unavailable' });
      }
      return respond(404, { status: 'not found' });
    })();
  });
}
