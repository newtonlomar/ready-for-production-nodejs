# 05 — Background jobs and the outbox

```mermaid
flowchart LR
  API -->|one transaction| DB[(PostgreSQL)]
  DB --> Outbox[outbox event]
  Publisher --> Queue[(Queue)]
  Queue --> Worker
  Worker --> External[Email / API]
```

Never publish a job before committing the database change it describes. The transactional outbox writes state and an event in one transaction; a publisher retries delivery afterwards. Consumers must be idempotent because at-least-once delivery can run a job more than once. Retry transient failures with exponential backoff and a bounded attempt count; route permanent failures to a dead-letter queue for inspection.

`idempotency.ts` illustrates the consumer contract. In production, persist the completed key in PostgreSQL or Redis with the same transaction/retention rules as the job—not in process memory.

Further reading: [transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) and [AWS retry behavior](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/retry-backoff.html).
