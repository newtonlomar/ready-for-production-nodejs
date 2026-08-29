# 01 — REST API

A deliberately small Express API that demonstrates the production boundary: validation, predictable errors, request IDs, structured logs, payload limits, security headers, and an explicit browser-origin allowlist.

```mermaid
flowchart LR
  B[Browser / client] -->|HTTPS| H[Helmet + CORS]
  H --> L[Pino HTTP request log]
  L --> V[Zod validation]
  V --> R[Todo routes]
  R --> E[Central error handler]
```

## Run

From the repository root:

```sh
npm ci
npm run dev:api
curl http://localhost:3000/health
```

Set `CORS_ORIGINS` to a comma-separated list of exact frontend origins in deployment. Do not use `origin: true` with credentialed CORS: it reflects an arbitrary requester’s origin.

## What to notice

- **Boundary validation:** Zod validates untrusted JSON before it reaches application code.
- **Logs:** request IDs support incident investigation; authorization and cookie fields are redacted.
- **HTTP defaults:** Helmet, a 100 KB body limit, no framework fingerprint, and stable error shapes reduce common exposure.
- **Dependency boundary:** this example has only the packages needed for its concern, all with exact versions.

Further reading: [Express production security](https://expressjs.com/en/advanced/best-practice-security.html), [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html), [Pino redaction](https://getpino.io/#/docs/redaction), and [Zod](https://zod.dev/).
