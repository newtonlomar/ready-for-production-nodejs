Human pair: ../humans/README.md — keep both in sync.

# Ready for Production Park — design spec (source of truth for agents)

Status: v1 draft, 2026-12-08. Brand: **Ready for Production** (not "…Node.js": a V2 will add Rust, so names,
URLs and the API contract must stay language-agnostic).

## 1. Goal

A browser game that teaches, for real, every tool in this repository. A cartoon "soft clay" toy car, seen from above,
drives through an amusement park. Each attraction demonstrates one tool (or a small set) **against the real running
backend**: real latency, real queue round-trip, real test code, real CI pipeline. Educational first, fun second, never
boring. Bilingual **EN / PT-BR** (default from `navigator.language`, switchable, persisted in `localStorage`).

The showcase is separate from the scaffold: `examples/` stays a reusable template; `showcase/` consumes the same
stack and patterns.

## 2. Non-negotiables

- Browser only, light, 60 fps on a mid laptop; works on mobile (touch joystick). JS budget ≤ 350 KB gzip initial.
- Procedural geometry only (no downloaded models/textures). Clay look: `MeshStandardMaterial` roughness 0.75–1.0,
  metalness 0, rounded geometry, soft shadows, hemisphere + one directional light, pastel palette, gentle fog.
  References for feel: bruno-simon.com, coastalworld.com.
- Analogies must be **coherent**. If a classic ride doesn't fit, use a non-park game themed as a park booth.
- Every stop: ≤ 60 words of explanation + the live demo + "Read more" link (repo docs / official docs).
- On mini-game failure: explain why, then auto-play the correct solution and show it. Never block progress.
- Fixed footer always visible: "Made for / Feito para **festadascriancas.org**" (link https://festadascriancas.org).
- "Text mode" (no WebGL) with the same content for accessibility, reduced motion and SEO.
- Security: everything visitor-controlled is untrusted (see §7).

## 3. Movement and path

- One continuous spline road (Catmull-Rom) that winds through the park, never a straight line.
- Car stays in a corridor: lateral offset clamped to ±3 m around the spline; forward/backward freely. Arcade physics,
  hand-written (no physics engine): acceleration, drag, steering, soft collision with corridor edges.
- Camera: top-down tilted (~55–65° pitch), smooth follow with look-ahead; the whole car always visible.
- Controls: WASD/arrows, touch joystick; `E`/tap to interact when near a stop. Car color picker at the entrance.
- **Zones** gated by a barrier: all stops in a zone must be completed to open the next barrier. Stops inside a zone
  marked "parallel" can be done in any order. Progress saved in `localStorage` (and server-side visitor id).

## 4. Attractions (learning order)

| #   | Zone                | Stop (park theme) | Tool(s)                                                            | Coherent analogy                                                                     | Real demo                                                                                              |
| --- | ------------------- | ----------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 1   | Entrance            | Main Gate         | HTTPS, reverse proxy (Caddy), security headers (Helmet)            | Everyone enters through one gate; the guard checks bags                              | Fetch `/api/v1/gate`; show protocol, TLS, real response headers                                        |
| 2   | Entrance (parallel) | Ticket Booth      | REST API, Zod validation, stable errors                            | A ticket must have valid fields or the booth refuses it                              | `POST /tickets` valid → 201; invalid → 400 with error shape; latency                                   |
| 3   | Entrance (parallel) | Park Map Kiosk    | OpenAPI / Swagger UI                                               | The map lists every route of the park                                                | Open real `/docs`; highlight the routes used so far                                                    |
| 4   | Foundations         | Lockers           | PostgreSQL, migrations, parametrized SQL                           | You store your stuff and it is still there when you return                           | Save car (color, nickname); reload → still there; show SQL + latency                                   |
| 5   | Foundations         | Locker Keys       | Postgres Row-Level Security                                        | Your key only opens your locker                                                      | Try to open another visitor's locker → RLS returns nothing                                             |
| 6   | Speed (parallel)    | Popcorn Stand     | Redis cache-aside, TTL, invalidation                               | First batch takes time to pop; next customers get the warm batch until it goes stale | Heavy leaderboard query (~2 s) → MISS; again → HIT in ms; TTL countdown                                |
| 7   | Speed (parallel)    | Turnstile         | Redis rate limiting                                                | A turnstile lets N people per interval                                               | Mash the button → 429 + `Retry-After`                                                                  |
| 8   | Identity            | Wristband Station | Password hashing (scrypt), HttpOnly/SameSite session cookie, authz | Wristband proves you paid; VIP area checks the wristband                             | Register/login; see hash format (never the password); VIP 401→200                                      |
| 9   | Async               | Roller Coaster    | Queue (Redis Streams), separate worker, retries, idempotency       | Riders wait in line; cars leave when ready; the same ticket can't ride twice         | Enqueue ride, watch position, worker id, retry with backoff, result returned                           |
| 10  | Async (parallel)    | Ferris Wheel      | Server-Sent Events                                                 | Gondolas show who is in the park right now                                           | Live gondolas = connected visitors, live park events                                                   |
| 11  | Async (parallel)    | Log Flume         | Node streams, backpressure                                         | Water flows in chunks; a blocked channel makes the source wait                       | Stream generated rows; slow the consumer → producer pauses (visualized)                                |
| 12  | Quality (parallel)  | Safety Inspection | Jest unit/integration tests                                        | Every ride is inspected before opening                                               | Show real test code for the coaster idempotency + real report from CI                                  |
| 13  | Quality (parallel)  | High Striker      | Load testing, percentiles, Pino logs + request ids                 | The striker measures strength; we measure latency under load                         | Fire a bounded burst; p50/p95/p99 chart; your own log lines by request id                              |
| 14  | Operations          | Container Dock    | Docker (multi-stage, non-root, read-only)                          | Each ride ships in a standard container                                              | Show Dockerfile, image size, uid, read-only FS check, which container served you                       |
| 15  | Operations          | Control Tower     | Kubernetes (K3s), probes, replicas; PM2 as single-VM alternative   | The tower supervises every ride and restarts broken ones                             | Real pod list (sanitized), readiness/liveness, replica count                                           |
| 16  | Operations          | Hall of Fame      | CI/CD (GitHub Actions), atomic commits                             | Sign the park wall; inspectors approve before it is painted                          | Visitor writes a name → real commit in guestbook repo → live pipeline steps → name appears on the wall |
| —   | Exit                | Exit Gate         | Umami analytics (privacy-friendly)                                 | The exit counter counts visitors, not people                                         | Aggregated visitor count; donation CTA; "Use this template" link                                       |

Layering rationale: HTTP before data; data before cache; identity before async work; quality before operations; CI/CD
last because it ships everything above.

## 5. Architecture

```
showcase/
  humans/   visual docs (README with Mermaid, index.html)
  LLMs/     this spec + per-area detailed docs
  shared/   zod schemas + TS types for the API contract (workspace @rfp-park/shared)
  api/      Express 5 API (workspace @rfp-park/api) — starter patterns from examples/01
  worker/   queue consumer + scheduled cleanup (workspace @rfp-park/worker)
  web/      Vite + TypeScript + Three.js, vanilla TS UI overlay (workspace @rfp-park/web)
  deploy/   compose (local), k3s manifests (kustomize), Caddy snippet, Umami
  guestbook-template/  seed files for the separate public guestbook repo
```

- API prefix `/api/v1`; OpenAPI 3.1 generated from zod schemas, served at `/openapi.json`, UI at `/docs`.
- Postgres 17 (one database `park`, non-superuser app role, RLS on visitor-owned tables). Umami uses a separate
  database on the same server.
- Redis 7: cache, rate limit, Streams queue, SSE fan-out (pub/sub).
- Visitor identity: anonymous random id in a signed HttpOnly, Secure, SameSite=Lax cookie. Visitor data purged after
  7 days by the worker.
- Observability: Pino JSON logs with request id; `/metrics` (Prometheus text) only on the internal port, never
  exposed by Caddy. Health: `/health` (liveness) and `/ready` (DB + Redis).
- Contract-first: the web app only depends on `@rfp-park/shared` + OpenAPI, so a Rust API (V2) can replace `api/`.

## 6. Deployment

- Target: a single VM (Docker installed, a host Caddy or nginx terminating TLS). Example domain `park.example.com`.
- K3s single node with Traefik disabled; Caddy on the host terminates TLS and reverse-proxies to a K3s NodePort
  bound to 127.0.0.1. Nginx config provided as an alternative.
- Lightweight images: `node:24-alpine` pinned by version, `postgres:17-alpine`, `redis:7-alpine`, Umami official.
  Resource requests/limits on every pod. Images built locally or by CI and pulled from GHCR.
- First deploy is done **interactively with the user** (see `DEPLOY.md`): each step = user runs something on the VM and
  sends the output; next step is written from that output.

## 7. Security model

- Untrusted inputs: every body, header, query, the guestbook name, SSE clients. Zod everywhere, body limit 16 KB.
- Global per-IP rate limit (Redis) + per-endpoint limits; heavy endpoints (popcorn MISS, flume, striker) have strict
  budgets so the demo can't be used for DoS amplification. Striker burst is bounded server-side.
- Guestbook: name 2–24 chars, Unicode letters/spaces/`-'.` only, NFC normalized, denylist, 1 entry per visitor per
  day, global cap per hour. The commit goes to a **separate public repo** through a **GitHub App** installed only on
  that repo (contents: write, actions: read). Its CI (Jest) re-validates the entry; a failed pipeline is shown to the
  visitor as a lesson. Private key only in a K8s Secret.
- Control Tower reads pods through a ServiceAccount limited to `get/list pods` in its namespace; output whitelisted
  (name, phase, ready, restarts, age). Container Dock exposes no env or secrets.
- CSP strict (no inline scripts), HSTS (`max-age=31536000; includeSubDomains`) at the host proxy, Helmet on API, CORS allowlist = the site origin only.
- Containers: non-root, read-only root FS, `cap_drop: ALL`, `no-new-privileges`, resource limits.
- No secrets in Git, images or the web bundle. `npm ci --ignore-scripts`, audit gates in CI.

## 8. Build phases (atomic commits, push as we go)

1. Workspaces scaffold (shared/api/web/worker) + CI wiring.
2. Scene: ground, spline road, clay car controller, camera, HUD, i18n, footer, text mode. **First visual deliverable**
   with Main Gate + Ticket Booth live → first deploy guide.
3. Zones 2–7 in order, one stop per task (API endpoint + tests + 3D booth + panel + docs).
4. Guestbook repo + GitHub App + Hall of Fame.
5. Umami, exit gate, polish pass, performance budget check, security review of every layer.
6. LinkedIn video (scripted "tour mode" recorded in the browser, 45–60 s, smooth cuts per scene).
