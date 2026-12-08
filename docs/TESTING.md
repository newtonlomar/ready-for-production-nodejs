# Testing guide

Prefer the smallest test that proves the behavior, then add a higher-level test when a boundary can fail.

| Layer       | Proves                                          | Keep out                 |
| ----------- | ----------------------------------------------- | ------------------------ |
| Unit        | Pure behavior, validation, transformations      | Network, clock, database |
| Integration | SQL, Redis, filesystem, HTTP adapter boundaries | Other remote systems     |
| Contract    | API request/response compatibility              | Implementation details   |
| End-to-end  | Critical user journey through real services     | Every edge case          |

## Arrange, act, assert

Name tests by behavior, use small inputs, and assert an observable outcome. One setup helper may create test data; hidden behavior belongs in the test itself. Fake clocks and random IDs only at their boundary.

## Docker integration tests

Use a separate disposable database, migrate it once, and clean data between tests. Test security controls with the same kind of unprivileged database role used in production—superusers bypass PostgreSQL RLS. Local containers validate the integration seam; CI and a provider environment validate deployment-specific behavior.

## What not to test

Avoid snapshots of large responses, mocks that duplicate the implementation, and private function calls. Tests should make a refactor safe, not freeze the code’s shape.

Further reading: [Google testing blog](https://testing.googleblog.com/), [Martin Fowler on test pyramid](https://martinfowler.com/articles/practical-test-pyramid.html), and [Jest](https://jestjs.io/docs/getting-started).
