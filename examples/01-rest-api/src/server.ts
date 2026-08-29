import { createServer } from 'node:http';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const server = createServer(createApp(config));

server.listen(config.PORT, () => {
  console.log(`REST API listening on port ${config.PORT}`);
});

function shutDown(signal: NodeJS.Signals): void {
  server.close((error) => {
    if (error) {
      console.error({ error, signal }, 'graceful shutdown failed');
      process.exitCode = 1;
    }
  });
}

process.once('SIGTERM', shutDown);
process.once('SIGINT', shutDown);
