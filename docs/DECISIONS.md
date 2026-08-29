# Working decisions

These defaults keep the cookbook coherent until a use case needs a deliberate exception.

| Decision             | Default                                        | Why                                                                                  |
| -------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| Runtime              | Node.js 24 LTS                                 | A supported, modern baseline with native `fetch`, test runner, and permissions work. |
| Dependency policy    | Exact versions + committed lockfile            | Builds are reproducible; updates are explicit and reviewable.                        |
| Local infrastructure | Docker Compose                                 | PostgreSQL and Redis behave like real services without requiring host installation.  |
| Network exposure     | Bind local services to `127.0.0.1`             | Development databases are not exposed to the LAN by default.                         |
| Examples             | One numbered, runnable application per pattern | Readers can learn a pattern in isolation and compare it with the next one.           |
| Security gate        | `npm ci`, production audit, lint, types, tests | Unsafe or unreproducible changes should not become the baseline.                     |

Further reading: [Node.js releases](https://nodejs.org/en/about/previous-releases), [npm lockfiles](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json), and [Docker Compose](https://docs.docker.com/compose/).
