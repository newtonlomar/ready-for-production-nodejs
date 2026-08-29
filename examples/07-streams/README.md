# 07 — Node.js streams

```mermaid
flowchart LR
  Source[File / HTTP input] --> Transform
  Transform --> Sink[Response / storage]
  Sink -.backpressure.-> Transform
  Transform -.backpressure.-> Source
```

Use `pipeline()` to connect streams: it forwards errors, closes resources, and honors backpressure. Do not collect an unbounded upload or export in memory. Set input limits, propagate cancellation through `AbortSignal`, and treat each decoded record as untrusted input.

Further reading: [Node streams](https://nodejs.org/api/stream.html) and [backpressure](https://nodejs.org/en/learn/modules/backpressuring-in-streams).
