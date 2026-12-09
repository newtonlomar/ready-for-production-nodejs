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

/** The only swagger-ui-dist files the page above loads. Everything else in the package stays unreachable. */
const SWAGGER_ASSETS = ['swagger-ui.css', 'swagger-ui-bundle.js'] as const;

export function createDocsRouter(): Router {
  const router = express.Router();
  const document = buildOpenApiDocument();

  router.get('/openapi.json', (_request, response) => response.status(200).json(document));
  router.get('/docs', (_request, response) => response.status(200).type('html').send(page));
  const assetsDirectory = swaggerUi.getAbsoluteFSPath();
  for (const name of SWAGGER_ASSETS) {
    router.get(`/docs/assets/${name}`, (_request, response, next) =>
      response.sendFile(name, { root: assetsDirectory }, (error) => {
        if (error) next(error);
      })
    );
  }
  router.use('/docs/init', express.static(publicDirectory, { index: false }));
  return router;
}
