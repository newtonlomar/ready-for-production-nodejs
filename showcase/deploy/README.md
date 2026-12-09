# Deploy

Local full stack (Docker Compose) and a K3s kustomize base for the Ready for Production Park.

## Local: Docker Compose

```bash
cd showcase/deploy
cp .env.example .env        # then set POSTGRES_PASSWORD and REDIS_PASSWORD
docker compose up --build   # web on http://127.0.0.1:8080, api on 127.0.0.1:3000
docker compose down         # add -v to drop the rfp-park_* volumes
```

All services run with `cap_drop: ALL`, `no-new-privileges`, memory and PID limits, and (except Postgres' data dir) a
read-only root filesystem. Postgres keeps only the five capabilities its entrypoint needs to drop privileges.
Every published port is bound to loopback.

## K3s

```mermaid
flowchart LR
  U[Browser] -->|HTTPS 443| C[Host Caddy or nginx<br/>TLS + HSTS]
  C -->|127.0.0.1:30080| NP[NodePort web-nodeport]
  subgraph K3s namespace rfp-park
    NP --> W[web: Caddy + static build]
    W -->|/api /docs /health| A[api x2]
    A --> P[(postgres StatefulSet<br/>PVC 2Gi)]
    A --> R[(redis<br/>PVC 512Mi)]
    K[worker] --> P
    K --> R
  end
```

K3s install settings (`/etc/rancher/k3s/config.yaml`, pinned release, see `../LLMs/DEPLOY.md`): `write-kubeconfig-mode: "0600"`,
`secrets-encryption: true`, `disable: [traefik, servicelb]`, `kube-proxy-arg: ["nodeport-addresses=127.0.0.0/8"]`. With ufw
active (routed policy DROP) allow pod traffic first: `sudo ufw allow in on cni0 from 10.42.0.0/16 comment 'k3s pods'`.
Do not `kubectl wait --for=condition=Ready pod --all` in `kube-system`: it hangs on the `Completed` `helm-install-*` pod.

Apply (K3s installed with `--disable traefik`):

```bash
kubectl apply -f showcase/deploy/k8s/namespace.yaml
kubectl -n rfp-park create secret generic park-secrets \
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  --from-literal=REDIS_PASSWORD="$(openssl rand -hex 24)"
# pin real tags first: (cd showcase/deploy/k8s && kustomize edit set image rfp-park-api=ghcr.io/newtonlomar/rfp-park-api:<tag>)
kubectl apply -k showcase/deploy/k8s
```

Images are referenced as `rfp-park-{web,api,worker}` in the manifests and rewritten to
`ghcr.io/newtonlomar/rfp-park-<name>:<tag>` by the `images:` block in `k8s/kustomization.yaml`.
Requests total about 570m CPU and 830 MiB; limits are set on every container.

Host proxy: `caddy/ready-for-production.caddy` (preferred) or `nginx/ready-for-production.conf` (certbot notes inside).
Replace `park.example.com` with your hostname. By default the Caddy file uses automatic HTTPS and `{remote_host}` as client IP.
If you put a CDN such as Cloudflare in front, a commented variant in the file shows the origin-certificate `tls` line and
`CF-Connecting-IP` as client IP (safe only while the firewall admits :443 from the CDN's ranges alone). The host Caddy may be a
Docker container with `network_mode: host`: drop the file into its `import` folder and validate/reload inside the container.
Images are multi-arch (amd64 + arm64), so x86_64 and arm64 (aarch64) VMs both work.

Set `CORS_ORIGINS` in `k8s/api.yaml` to your own public origin (it currently holds the demo's origin).

To roll out a new tag: `git checkout -- showcase/deploy/k8s/kustomization.yaml && git pull --ff-only`, re-pin the tags, `apply -k`,
then `rollout status` for api/web/worker (old pods leave only after the new ones are Ready).

### Disk report

`scripts/vm-disk.sh` is a read-only, colored report (filesystems, `docker system df`, unused images, container log sizes,
K3s, journald, biggest folders, cleanup suggestions; it never deletes). Install pinned by commit SHA and review it first:
`sudo install -m 755 vm-disk.sh /usr/local/bin/vm-disk`, then `sudo watch -c -n 300 vm-disk`. Old images pile up over deploys:
`docker image prune -a` removes only images no container uses, `k3s crictl rmi --prune` does the same for K3s, and Docker's
`json-file` logs have no size cap unless `max-size`/`max-file` are set in `daemon.json`.

### NodePort exposure

A K3s NodePort is opened by kube-proxy on every node interface, not only loopback, so `30080` would be reachable
from the internet. Pick one:

- Restrict kube-proxy (preferred): K3s flag `--kube-proxy-arg=nodeport-addresses=127.0.0.0/8` (config file:
  `kube-proxy-arg: ["nodeport-addresses=127.0.0.0/8"]`), so the NodePort only answers on loopback.
- Firewall: block inbound `30080` with a cloud security group, or an nftables/iptables rule placed before
  kube-proxy's DNAT. Plain `ufw deny 30080/tcp` is not reliable here: kube-proxy rewrites NodePort traffic in
  `PREROUTING`, before ufw's `INPUT` rules see it (the same reason Docker-published ports bypass ufw).

Either way, confirm from another machine that `curl http://<vm-ip>:30080` fails (see `../LLMs/DEPLOY.md`, Step 4).

### TRUST_PROXY in the cluster

The API defaults to `TRUST_PROXY=loopback`, which fits Caddy on the same host. In Kubernetes the TCP peer is the web
pod (pod CIDR) or a kube-proxy-translated node address, never `127.0.0.1`, so `loopback` would ignore
`X-Forwarded-For` and all visitors would share one rate-limit key. `k8s/api.yaml` therefore sets the K3s default pod
and service CIDRs (`10.42.0.0/16,10.43.0.0/16`). Adjust if the cluster CIDRs were changed. Note the client IP chain
is host Caddy -> web Caddy -> api; confirm on the VM that the real address ends up in the API logs.

## Security notes

- Every pod: `runAsNonRoot`, read-only root FS, no privilege escalation, `drop: ALL`, `RuntimeDefault` seccomp, no
  ServiceAccount token. The namespace enforces the `restricted` Pod Security Standard.
- NetworkPolicies: default-deny ingress and egress. Ingress: anywhere -> web:8080, web -> api:3000, api/worker/migrate
  -> postgres:5432, api/worker -> redis:6379. Egress: DNS to `kube-system` pods labelled `k8s-app: kube-dns`, plus the
  same hops. No pod reaches the internet, the node or a metadata endpoint. (K3s enforces NetworkPolicy via its
  embedded controller.)
  - Before applying, check the DNS label (it must list the CoreDNS pod; if it does not, adjust `allow-dns-egress`
    first): `kubectl -n kube-system get pods -l k8s-app=kube-dns`.
  - After applying, open the site and play one stop that hits the database (lockers) and one that hits Redis
    (coaster). `kubectl -n rfp-park logs deploy/api` must show no `EAI_AGAIN`/`ENOTFOUND`/timeout errors.
  - Rollback if the park cannot reach its database or Redis:
    `kubectl -n rfp-park delete networkpolicy default-deny-egress`.
- Secrets are created imperatively and never committed; `k8s/**/secret.yaml` is git-ignored.
  Redis receives its password as a container arg (visible only inside the pod).
- Web: strict CSP, nosniff, COOP, minimal Permissions-Policy, `admin off`, unprivileged port 8080. Its Caddy trusts
  private-range proxy hops (`trusted_proxies static private_ranges`) so the real client IP reaches the API rate limits;
  therefore :8080 and the NodePort must never be public.
- K3s Secrets are encrypted at rest (`secrets-encryption: true`).

## Security exceptions (Trivy)

`.github/workflows/park-images.yml` builds each image, scans it with Trivy (`CRITICAL,HIGH`) and only pushes if the scan
passes. Unfixed findings are not ignored globally; each accepted one is listed in `.trivyignore.yaml` (read through
`TRIVY_IGNOREFILE`, set by trivy-action's `trivyignores` input).

- Every entry needs a `statement`: why it does not affect us, and what change would make it relevant.
- Every entry needs `expired_at` (`YYYY-MM-DD`), at most 90 days from the day it is added. After that date Trivy stops
  suppressing it and CI fails again.
- On expiry: look for a fix first (bump the base image or package). Renew only after a fresh review, with a new
  statement and date.
- If a finding is unfixed and reachable, do not add an entry: fix, mitigate or stop the release.

## Pending

- Migrations run as the `migrate` Job (`k8s/migrations-job.yaml`) / compose `migrate` service; see `showcase/api/migrations/README.md`.
- Umami analytics (needs its own database, secret and a CSP update).
- Guestbook GitHub App secret, cookie signing secret, Control Tower ServiceAccount + RBAC.

### Worker

The worker consumes the `park:rides` Redis Stream (consumer group `riders`, consumer name = pod name), recovers rides
left pending by a crashed worker after 30 s (`XAUTOCLAIM`), and runs the hourly retention purge. It connects to Redis
and to PostgreSQL as `park_api` (never the superuser). `GET :9090/health` (liveness: the loop is turning) and
`/ready` (Redis) are for the kubelet / container healthcheck; the port is not published and NetworkPolicy
default-deny keeps other pods out. On SIGTERM it finishes the ride in progress (`terminationGracePeriodSeconds: 30`).

Streaming routes (SSE and NDJSON) need a reverse proxy that does not buffer: Caddy flushes `text/event-stream` and
unknown-length responses immediately; the nginx alternative sets `proxy_buffering off`.

### Redis in the API

The API readiness probe (`/ready`) checks PostgreSQL and Redis. Redis outages are handled per feature:

- Popcorn cache: falls back to PostgreSQL (`X-Cache: BYPASS`); PostgreSQL is the source of truth.
- Global per-IP rate limit (300/min on `/api`): fails OPEN with a warning. A protection layer must not turn into an outage.
- Turnstile demo (5 passes/10 s per visitor): fails CLOSED (503). Without the counter the route has no meaning and
  would silently allow everything.

`HOST` defaults to `127.0.0.1`; the container images, compose and k3s set `HOST=0.0.0.0` explicitly.
