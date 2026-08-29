# 10 — Astro and TanStack web client

```mermaid
flowchart LR
  Astro[Astro landing page] --> App[TanStack Router]
  App --> Query[TanStack Query cache]
  Query --> API[REST API]
```

Astro owns content-first pages; TanStack Router owns typed application navigation; TanStack Query owns server-state caching. Do not put authorization decisions in the browser. Use HTTPS API origins, treat API data as untrusted, configure an allowlist for CSP/connect sources, and invalidate queries after mutations rather than hand-editing stale cache data.

Further reading: [Astro security](https://docs.astro.build/en/guides/security/) and [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview).
