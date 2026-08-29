# Curriculum

The repository grows as a sequence of small, production-minded applications. Every example has a focused README, a runnable test command, tests, and an architecture diagram. **Foundation** means the core boundary is implemented and tested; each README identifies the deeper production extensions to add next.

| Example               | Focus                                                       | Status     |
| --------------------- | ----------------------------------------------------------- | ---------- |
| `01-rest-api`         | Express, validation, structured logs, safe HTTP defaults    | Foundation |
| `02-postgres`         | migrations, transactions, pooling, query plans, focused RLS | Foundation |
| `03-redis`            | cache-aside, rate limiting, idempotency                     | Foundation |
| `04-auth`             | sessions/JWT, password handling, authorization              | Foundation |
| `05-background-jobs`  | queues, retries, outbox pattern                             | Foundation |
| `06-realtime`         | WebSockets and server-sent events                           | Foundation |
| `07-streams`          | Node streams and backpressure                               | Foundation |
| `08-serverless`       | HTTP handlers and Lambda deployment boundaries              | Foundation |
| `09-cli`              | secure production CLI design                                | Foundation |
| `10-web`              | TanStack Query/Router and Astro landing page                | Foundation |
| `11-load-and-observe` | k6/Artillery, metrics, profiling                            | Foundation |
| `12-aws`              | S3 presigned URLs and common free-tier integrations         | Foundation |

Further reading: [The Twelve-Factor App](https://12factor.net/) and [OWASP Node.js Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Nodejs_Security_Cheat_Sheet.html).
