# Architecture map

The examples are separate on purpose: readers can focus on one boundary at a time. Together they form an incremental production application.

```mermaid
flowchart TB
  Client[Web client / CLI] --> API[REST API]
  API --> Auth[Authentication]
  API --> PG[(PostgreSQL + RLS)]
  API --> Redis[(Redis)]
  API --> Jobs[Outbox / workers]
  Jobs --> AWS[AWS services]
  API --> RT[SSE / WebSocket]
  API --> Obs[Logs, metrics, traces]
  Load[Load tests] --> API
```

## Boundaries

| Boundary               | Owner               | Core rule                                                                  |
| ---------------------- | ------------------- | -------------------------------------------------------------------------- |
| HTTP                   | REST API            | Validate every untrusted input and return stable errors.                   |
| Identity               | Auth                | Authenticate once; authorize every resource.                               |
| Persistence            | PostgreSQL          | Migrations own schema; transactions own consistency.                       |
| Tenant data            | RLS                 | Use a non-superuser application role and transaction-local tenant context. |
| Cache and coordination | Redis               | It may fail; PostgreSQL remains the source of truth.                       |
| Asynchronous work      | Outbox/worker       | At-least-once delivery requires idempotency.                               |
| Cloud                  | AWS adapter         | Keep provider SDKs at the edge of the domain.                              |
| Observability          | Logs/metrics/traces | Correlate every request across boundaries.                                 |

Further reading: [domain-driven design](https://martinfowler.com/bliki/DomainDrivenDesign.html) and [C4 model](https://c4model.com/).
