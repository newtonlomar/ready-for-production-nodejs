# 08 — Serverless handlers

```mermaid
flowchart LR
  Gateway --> Handler
  Handler --> Domain[Domain service]
  Domain --> DB[(PostgreSQL)]
  Handler --> Logs[Structured logs]
```

Keep handlers thin: parse the provider event, establish request context, call domain code, and map the response. Set explicit timeout and memory limits, reuse clients outside the handler, validate every event, and make retries idempotent. Local emulators test integration; they do not replace provider deployment tests.

Further reading: [AWS Lambda best practices](https://docs.aws.amazon.com/lambda/latest/dg/best-practices.html).
