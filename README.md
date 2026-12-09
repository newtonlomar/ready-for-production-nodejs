# Ready for Production Node.js

A Docker-first, test-heavy reference application for beginner-to-intermediate full-stack developers who want to understand how production Node.js systems are assembled—without mistaking complexity for quality.

## The path

```mermaid
flowchart LR
  A[01 REST API] --> B[02 PostgreSQL]
  B --> C[03 Redis]
  C --> D[04 Auth]
  D --> E[05 Jobs]
  E --> F[06 Realtime + streams]
  F --> G[07 Serverless, CLI, web, AWS, load]
```

Each numbered example extends the same mental model, remains independently runnable, and includes an architecture diagram, readable tests, security notes, and links for deeper study. The complete order is in [the curriculum](docs/CURRICULUM.md).

## Quick start

**Prerequisites:** [Docker Engine and Compose](https://docs.docker.com/get-docker/), Git, and Node.js **24.23.0**. Docker is required for every example that uses infrastructure.

```sh
cp .env.example .env
# Replace the placeholder secrets in .env.
docker compose up --build
npm ci
npm run check
```

Visit `http://localhost:3000/health` once the first example is running. `docker compose up --build` runs the API and its local dependencies; use `docker compose up -d postgres redis` only when developing the API directly with `npm run dev:api`.

## Non-negotiable guardrails

- Exact package versions and a committed lockfile; use `npm ci`, never an implicit dependency update.
- No lifecycle scripts during dependency installation; they are reviewed before being enabled.
- Production dependency advisories block the security check: `npm run audit:prod`.
- Docker databases bind only to loopback and require passwords, even locally.
- Examples validate untrusted input, keep secrets out of Git, and make their trust boundaries visible.

See [the security policy](SECURITY.md), [the security review process](docs/SECURITY-REVIEW.md) and [working decisions](docs/DECISIONS.md) for the reasoning. For the first runnable application, start with [01 — REST API](examples/01-rest-api/README.md).

The shared [testing guide](docs/TESTING.md) explains how examples choose unit, integration, contract, and end-to-end coverage.

See the [architecture map](docs/ARCHITECTURE.md) for how the examples fit together.

## Contributing

Contributions are welcome, in English or Portuguese. Start with [CONTRIBUTING.md](CONTRIBUTING.md): how to report bugs, suggest rides, fix translations, run the project locally, and what a pull request needs. Security issues go through [SECURITY.md](SECURITY.md), never a public issue.
