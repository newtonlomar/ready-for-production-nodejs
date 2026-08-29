# 11 — Load testing and observability

```mermaid
flowchart LR
  Load[k6 / Artillery] --> API
  API --> Metrics[Metrics]
  API --> Traces[Traces]
  API --> Logs[Structured logs]
  Metrics --> Dashboard[Dashboard / alerts]
```

Define the user journey and success criteria before a load test: latency percentiles, error rate, saturation, and throughput. Start below expected load, ramp gradually, and watch the database and queue as well as the API. Correlate logs, metrics, and traces with request IDs. Never use production credentials or real personal data in load tests.

Further reading: [k6 testing types](https://grafana.com/docs/k6/latest/testing-guides/test-types/) and [OpenTelemetry concepts](https://opentelemetry.io/docs/concepts/).
