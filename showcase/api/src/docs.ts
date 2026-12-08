import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import express, { type Router } from 'express';
import { buildOpenApiDocument } from './openapi.js';

const require = createRequire(import.meta.url);
const swaggerUi = require('swagger-ui-dist') as { getAbsoluteFSPath: () => string };
const publicDirectory = fileURLToPath(new URL('../public', import.meta.url));

// Every script and stylesheet is a same-origin file, so Helmet's default CSP (script-src 'self') works as is.
const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Park Map - API docs</title>
    <link rel="stylesheet" href="/docs/assets/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="/docs/assets/swagger-ui-bundle.js"></script>
    <script src="/docs/init/swagger-init.js"></script>
  </body>
</html>
`;

export function createDocsRouter(): Router {
  const router = express.Router();
  const document = buildOpenApiDocument();

  router.get('/openapi.json', (_request, response) => response.status(200).json(document));
  router.get('/docs', (_request, response) => response.status(200).type('html').send(page));
  router.use('/docs/assets', express.static(swaggerUi.getAbsoluteFSPath(), { index: false }));
  router.use('/docs/init', express.static(publicDirectory, { index: false }));
  return router;
}
