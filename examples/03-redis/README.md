# 03 — Redis cache and idempotency

Redis is an optimization and coordination service, not the source of truth.

```mermaid
flowchart LR
  Client --> API
  API -->|cache-aside| Redis[(Redis)]
  API -->|cache miss or write| Postgres[(PostgreSQL)]
  API -->|invalidate after commit| Redis
```

This example teaches versioned tenant-namespaced keys, bounded TTLs, cache-aside reads, invalidation after successful database commits, rate limiting, and idempotency records. `cache-aside.ts` shows the important failure behavior: a Redis outage degrades to PostgreSQL rather than taking the API down.

Further reading: [Redis Node client](https://redis.io/docs/latest/develop/clients/nodejs/) and [cache-aside](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside).
