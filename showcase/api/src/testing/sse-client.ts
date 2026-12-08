import http from 'node:http';

export interface SseFrame {
  event: string;
  data: unknown;
  id?: string;
}

export interface SseClient {
  status: number;
  headers: http.IncomingHttpHeaders;
  frames: SseFrame[];
  comments: string[];
  ended: Promise<void>;
  waitFor(predicate: (frames: SseFrame[]) => boolean, timeoutMs?: number): Promise<SseFrame[]>;
  close(): void;
}

/** Minimal EventSource for tests: parses `event:`, `data:`, `id:` and `:` comment lines from a raw HTTP stream. */
export function openSseClient(port: number, path: string, cookie: string): Promise<SseClient> {
  return new Promise((resolve, reject) => {
    const request = http.get(
      { host: '127.0.0.1', port, path, headers: { Cookie: cookie } },
      (res) => {
        const frames: SseFrame[] = [];
        const comments: string[] = [];
        let buffer = '';
        const waiters: Array<() => void> = [];
        const ended = new Promise<void>((done) => {
          res.on('end', done);
          res.on('close', done);
        });
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          let index = buffer.indexOf('\n\n');
          while (index !== -1) {
            const block = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            let event = 'message';
            let id: string | undefined;
            const data: string[] = [];
            for (const line of block.split('\n')) {
              if (line.startsWith(':')) comments.push(line);
              else if (line.startsWith('event: ')) event = line.slice(7);
              else if (line.startsWith('id: ')) id = line.slice(4);
              else if (line.startsWith('data: ')) data.push(line.slice(6));
            }
            if (data.length > 0) {
              const parsed = JSON.parse(data.join('\n')) as unknown;
              frames.push({ event, data: parsed, ...(id === undefined ? {} : { id }) });
            }
            index = buffer.indexOf('\n\n');
          }
          for (const wake of waiters.splice(0)) wake();
        });
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          frames,
          comments,
          ended,
          waitFor(predicate, timeoutMs = 10_000) {
            return new Promise((done, fail) => {
              const timer = setTimeout(
                () => fail(new Error(`timeout; frames: ${JSON.stringify(frames)}`)),
                timeoutMs
              );
              const check = (): void => {
                if (predicate(frames)) {
                  clearTimeout(timer);
                  done(frames);
                } else waiters.push(check);
              };
              check();
            });
          },
          close: () => request.destroy(),
        });
      }
    );
    request.on('error', reject);
  });
}
