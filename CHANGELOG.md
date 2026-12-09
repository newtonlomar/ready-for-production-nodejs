# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-09

The first periodic security review. Full report: [docs/security-reviews/2026-12-09.md](docs/security-reviews/2026-12-09.md).

### Security

- API: the CSRF guard is deny-by-default for every unsafe `/api` request (allowed `Origin`, or `Sec-Fetch-Site: same-origin`).
- API: per-IP caps on park events, ride streams and flumes, plus a 15-minute maximum stream lifetime.
- API: per-IP limit on locker writes; per-account login throttle; dummy hash warmed at startup.
- API: production refuses the shipped `COOKIE_SECRET` placeholders; `/docs` serves only the two Swagger UI files it needs.
- Database: migration `006` puts `pg_catalog` first in every `SECURITY DEFINER` search path and revokes `CREATE` on `public`.
- Kubernetes: default-deny egress with explicit allows (DNS, web→api, api/worker→postgres+redis, migrate→postgres); Pod Security `warn` and `audit` at `restricted`.
- Docker: base images pinned by tag and multi-arch digest; root Compose services hardened and Redis bumped to 7.4.12.
- Docs: the deploy guides no longer describe the demo's real host; proxy configs use a placeholder host and full HSTS.
- Project: disclosure policy with private reporting, CODEOWNERS, issue chooser pointing to private advisories, and a documented review process.
- Examples: safer defaults learners copy: Secure cookies, no password in URL errors, re-runnable RLS, strict UUIDs, race-free idempotency.

### Fixed

- API: body-parser client errors keep their 4xx status; graceful shutdown fails `/ready` and closes open streams; the popcorn lock is released only by its owner; ride state and TTL are written atomically; broken connections are not returned to the pool.
- Worker: a job that fails on every delivery is abandoned after 5 attempts instead of looping.
- Root `docker compose up` starts again (Redis healthcheck had no password).
- `npm run check` passes on `main` again (unformatted stylesheet).

### Upgrade notes

- Clients that send `POST`/`PUT`/`DELETE` to the API must come from an allowed origin (browsers do this already).
- Apply the new Kubernetes manifests with the new images: the `migrate` Job runs migration `006`. If DNS fails after the egress policies, roll back with `kubectl -n rfp-park delete networkpolicy default-deny-egress`.

## [0.1.0] - 2026-12-08

First public version: the examples and the park showcase (zones 1–4).

[0.2.0]: https://github.com/newtonlomar/ready-for-production-nodejs/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/newtonlomar/ready-for-production-nodejs/releases/tag/v0.1.0
