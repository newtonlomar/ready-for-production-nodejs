Human pair: ../humans/DEPLOY.md — keep both in sync.

# Interactive first deploy (agent playbook)

Audience: an AI agent guiding the owner through the **first manual deploy** of the Ready for Production Park to one VM.
The owner runs every command on the VM and pastes the output back. You review it, decide, and give the next step.

Target: K3s single node (Traefik and servicelb disabled), host Caddy terminating TLS for
`ready-for-production.newtonlomar.com.br` and proxying to `127.0.0.1:30080` (the `web-nodeport` Service). Images from
GHCR: `ghcr.io/newtonlomar/rfp-park-{api,worker,web}`, tagged `sha-<short>` and `latest` by
`.github/workflows/park-images.yml` (multi-arch: linux/amd64 + linux/arm64). Manifests: `showcase/deploy/k8s/` (namespace `rfp-park`, Pod
Security `restricted`, NetworkPolicies, Postgres StatefulSet 2Gi, Redis PVC 512Mi, api x2, web x1, worker x1; requests
about 570m CPU / 830 MiB RAM). Host proxy snippet: `showcase/deploy/caddy/ready-for-production.caddy`.

## Rules of engagement

1. One step at a time. Never send step N+1 before reviewing the output of step N.
2. Every step states: **commands**, **what you should see**, **rollback**. Give all three each time.
3. Read-only first. Anything that changes the VM (install, apply, reload, delete) needs the owner's explicit "yes" in
   the message right after you propose it. Anything destructive (`k3s-uninstall.sh`, `kubectl delete`, `crictl rmi`,
   firewall changes, editing the Caddyfile of the other apps) needs a **second**, explicit confirmation naming what
   will be lost.
4. **Secrets never come back to you.** Ask the owner to redact: passwords, tokens, private keys, `/etc/rancher/k3s/k3s.yaml`
   contents, `K3S_TOKEN` (`/var/lib/rancher/k3s/server/node-token`), kubeconfig `client-key-data`, full Caddyfile blocks of the
   other apps (hostnames of other apps may be replaced by `app1.example`), public IPs if the owner prefers (`x.x.x.x`),
   `docker inspect` env sections, `.env` files. If something sensitive is pasted anyway, say so, advise rotating it, and do not repeat it.
5. If the output does not match "what you should see", stop and diagnose; do not advance.
6. Never touch the two other apps (their containers, their Caddy site blocks, their ports).
7. Commands assume a sudo-capable user, bash, and network access to GitHub / GHCR / Let's Encrypt.
8. Commands marked UNVERIFIED depend on versions you could not check offline; ask for the output and adapt.

## Step 0 - Prerequisites and information gathering (read-only)

Ask the owner to run this single block and paste everything (after redaction). Nothing here changes the system.

```bash
echo "### OS";       cat /etc/os-release | head -4; uname -srm
echo "### CPU/RAM";  nproc; free -h; swapon --show
echo "### DISK";     df -h / /var /var/lib 2>/dev/null
echo "### CGROUP";   stat -fc %T /sys/fs/cgroup   # cgroup2fs = v2 (good)
echo "### DOCKER";   docker version --format '{{.Server.Version}}' 2>&1; docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Ports}}'
echo "### CADDY";    caddy version 2>&1; systemctl is-active caddy 2>&1; systemctl status caddy --no-pager 2>&1 | head -5; ls -la /etc/caddy 2>&1
echo "### LISTEN";   sudo ss -tlnp
echo "### FIREWALL"; (sudo ufw status verbose 2>&1 | head -20); (sudo nft list ruleset 2>&1 | head -40); (sudo iptables -S 2>&1 | head -30)
echo "### K3S?";     command -v k3s kubectl 2>&1; systemctl is-active k3s 2>&1
echo "### DNS";      dig +short A ready-for-production.newtonlomar.com.br; dig +short AAAA ready-for-production.newtonlomar.com.br; curl -4 -s https://ifconfig.me; echo
echo "### SYSCTL";   sysctl net.ipv4.ip_forward net.ipv4.conf.all.route_localnet 2>&1
```

If Caddy runs in Docker, also ask for `docker inspect <caddy-container> --format '{{json .HostConfig.NetworkMode}} {{json .Mounts}}'`
(no env section) and the container's published ports.

Also ask (not commands): cloud provider and whether a provider-level firewall / security group exists; whether
the repo `newtonlomar/ready-for-production-nodejs` is public (affects `git clone`); whether the GHCR packages are public.

What to look for:

| Check  | Good                               | Needs attention                                                                                     |
| ------ | ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| OS     | Debian/Ubuntu/RHEL-family, systemd | no systemd, Alpine (K3s works but flags differ)                                                     |
| Arch   | `x86_64` or `aarch64`              | anything else (e.g. `armv7l`): images will NOT run; stop (CI publishes amd64 + arm64 only)          |
| RAM    | >= 2 GiB free after the other apps | < 2 GiB: see decision table                                                                         |
| Disk   | >= 10 GiB free on `/var/lib`       | < 10 GiB: images + PVs + containerd need room                                                       |
| cgroup | `cgroup2fs`                        | `tmpfs` (v1): K3s still works but memory limits are weaker; note it                                 |
| Swap   | none, or small                     | K3s/kubelet (recent) tolerates swap only with config; ask owner to leave as is unless kubelet fails |
| Ports  | 6443, 10250, 30080, 8472/udp free  | anything listening there: see decision table                                                        |
| DNS    | A record equals the VM public IP   | empty or other IP: fix DNS before Step 4 (Caddy certificate issuance needs it)                      |
| Caddy  | version >= 2.6, one Caddyfile      | multiple include files, Caddy JSON config, or in a container                                        |

## Decision table (from Step 0 answers)

| Finding                                                          | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caddy under systemd, Caddyfile at `/etc/caddy/Caddyfile`         | Default path. Step 4 appends a site block and runs `caddy validate` + `systemctl reload caddy`.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Caddy in Docker (bridge network)                                 | `127.0.0.1` inside the container is not the host. With `nodeport-addresses=127.0.0.0/8` the NodePort is unreachable from the bridge. Options: (a) run the Caddy container with `network_mode: host` (changes the other apps; needs explicit consent), (b) drop the kube-proxy restriction, firewall 30080 and proxy to the host's docker-bridge gateway IP (`172.17.0.1:30080`, UNVERIFIED per setup), (c) install a small systemd Caddy only for this site (port conflict on 80/443, not viable). Ask the owner which. Do not pick for them. |
| Caddy with `import` directory (e.g. `/etc/caddy/conf.d/*.caddy`) | Drop `ready-for-production.caddy` as a new file there instead of editing the main file.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Caddy configured via JSON / API                                  | Do not use the Caddyfile snippet; translate to a JSON route or use `caddy adapt`. Ask the owner.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ufw active                                                       | Allow nothing new. Step 4 verifies 30080 is closed externally. Note kube-proxy installs its own iptables/nft rules; ufw rules do not reliably block NodePort traffic that kube-proxy DNATs in `PREROUTING`, so rely on `nodeport-addresses`, then verify externally.                                                                                                                                                                                                                                                                          |
| firewalld active                                                 | Same idea; also K3s docs recommend disabling firewalld/ufw or opening 6443/tcp, 8472/udp, 10250/tcp _only between cluster nodes_; for single node nothing needs opening to the internet. Never open 6443/10250 publicly.                                                                                                                                                                                                                                                                                                                      |
| No firewall                                                      | `nodeport-addresses` is then the only guard. Also suggest a provider security group allowing only 22, 80, 443.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Port 6443, 10250, 30080 or 8472/udp already in use               | Stop. Identify the process (`sudo ss -tlnp`). 6443 conflict: K3s flag `--https-listen-port=<n>` (note the changes in kubeconfig). 30080 conflict: change `nodePort` in `k8s/web.yaml` and the Caddy upstream together.                                                                                                                                                                                                                                                                                                                        |
| Existing Kubernetes / k3s / microk8s                             | Stop; ask the owner. Do not install a second one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| RAM < 2 GiB free                                                 | Warn. Options: api `replicas: 1` (saves ~128 MiB), keep web/worker at 1, add 1-2 GiB swap only with consent. Under 1.5 GiB: recommend a bigger VM; K3s alone idles around 500-700 MiB.                                                                                                                                                                                                                                                                                                                                                        |
| `ip_forward` = 0                                                 | K3s sets it itself; no action.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| DNS A record missing / wrong                                     | Owner creates `A ready-for-production -> VM IP` at the DNS provider. If behind a proxy (Cloudflare orange cloud), ask to set DNS-only until the certificate is issued.                                                                                                                                                                                                                                                                                                                                                                        |
| IPv6 AAAA present but VM has no IPv6                             | Remove AAAA, otherwise Let's Encrypt validation may fail.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Architecture is not x86_64 or aarch64                            | Stop and report; CI publishes linux/amd64 and linux/arm64 only (the tag is a multi-arch manifest, so the same tag works on Oracle Ampere/aarch64).                                                                                                                                                                                                                                                                                                                                                                                            |
| GHCR packages private                                            | Either set them public (preferred, see Step 3) or create a pull secret.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Summarize the findings back to the owner in 5-8 lines and propose Step 1 only after they agree.

Rollback: none needed (read-only).

## Step 1 - Install K3s (pinned)

Choose the version with the owner. Find the current stable at https://github.com/k3s-io/k3s/releases (or
`curl -s https://update.k3s.io/v1-release/channels | head`), and **pin it**. Never run the installer unpinned.
Example below uses a placeholder, replace `v1.XX.Y+k3s1` with the chosen release.

Preferred: a config file, so flags are reviewable and survive upgrades.

```bash
sudo mkdir -p /etc/rancher/k3s
sudo tee /etc/rancher/k3s/config.yaml >/dev/null <<'YAML'
write-kubeconfig-mode: "0600"
disable:
  - traefik
  - servicelb
kube-proxy-arg:
  - "nodeport-addresses=127.0.0.0/8"
YAML
sudo cat /etc/rancher/k3s/config.yaml
```

Then install (owner confirms first):

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION="v1.XX.Y+k3s1" sh -s - server
```

Equivalent flag form (same effect):
`sh -s - server --disable traefik --disable servicelb --write-kubeconfig-mode 600 --kube-proxy-arg=nodeport-addresses=127.0.0.0/8`.

Why each flag:

- `INSTALL_K3S_VERSION`: reproducible install; upgrades become a deliberate change.
- `--disable traefik`: the bundled Traefik would bind 80/443 and collide with the host Caddy; Caddy is the only ingress.
- `--disable servicelb`: klipper-lb (ServiceLB) creates host-port DaemonSets for `LoadBalancer` Services. We have none; this removes surprise host ports.
- `--write-kubeconfig-mode 600`: `/etc/rancher/k3s/k3s.yaml` is readable by root only (K3s defaults to 0600 unless told otherwise; the flag makes the intent explicit). Use `sudo k3s kubectl ...`, or copy it to `~/.kube/config` with `sudo install -o $USER -m 600`.
- `--kube-proxy-arg=nodeport-addresses=127.0.0.0/8`: makes kube-proxy answer NodePorts only on loopback, so `30080` is not exposed on the public interface. Real kube-proxy option (`--nodeport-addresses`, a CIDR list; `primary` is also accepted in newer Kubernetes). The config-file form is `kube-proxy-arg: ["nodeport-addresses=127.0.0.0/8"]`. Side effect: kube-proxy sets `net.ipv4.conf.all.route_localnet=1` so loopback DNAT works; this is expected. UNVERIFIED on the owner's exact K3s version: confirm with the NodePort test in Step 4. **If external access to 30080 still works or localhost access fails, use the firewall alternative below.**

Firewall alternative (use if the kube-proxy flag misbehaves, or in addition as defense in depth): block 30080 from
non-loopback. With nftables:

```bash
# UNVERIFIED chain layout; adapt to the owner's ruleset. Applies before kube-proxy DNAT only if hooked at prerouting with priority < -100.
sudo nft add table inet rfp_guard
sudo nft 'add chain inet rfp_guard pre { type filter hook prerouting priority -150; }'
sudo nft add rule inet rfp_guard pre iifname != "lo" tcp dport 30080 drop
```

and/or a provider security group that only allows 22/80/443. Prefer the security group; it is verifiable from outside and cannot be bypassed by local rules. Make nft rules persistent only on explicit request.

Coexistence with Docker: K3s uses its own embedded containerd (`/run/k3s/containerd`), a separate image store and
network from Docker. Docker containers and their ports are untouched. `docker images` will not show K3s images; use
`sudo k3s crictl images`. Both create iptables/nft rules; the two other apps keep working, but check them right after the install.

Resource expectations: K3s server idles around 400-700 MiB RAM and 5-10% of one core; the park adds about 830 MiB
requested (limits higher). A 2 vCPU / 4 GiB VM running the two other apps is comfortable; 2 GiB is tight.

Verify:

```bash
sudo k3s kubectl get nodes -o wide
sudo k3s kubectl get pods -A
sudo systemctl is-active k3s
sudo ss -tlnp | grep -E '6443|10250'
docker ps --format 'table {{.Names}}\t{{.Status}}'   # the other apps still up
curl -sI https://<other-app-domain> | head -1         # owner picks one of the other apps
```

You should see: node `Ready`; pods `coredns`, `local-path-provisioner`, `metrics-server` `Running` (no `traefik`, no `svclb-*`);
6443 and 10250 listening (6443 on all interfaces is normal, it must be blocked at the firewall / security group from the internet: ask the owner to confirm); the other apps answer.

Rollback (destructive, double confirmation, it removes the cluster and all park data):
`sudo /usr/local/bin/k3s-uninstall.sh`. It removes K3s and its containerd data; Docker and the other apps are unaffected.
Do not run it for a mere config change: edit `/etc/rancher/k3s/config.yaml` and `sudo systemctl restart k3s`.

## Step 2 - Namespace and secrets

The namespace file enforces Pod Security `restricted`. Secrets are never in Git; create them imperatively. Needs only
the VM, no pasted values.

Get the manifests onto the VM (choose one, the owner decides):

```bash
# A) public repo
git clone --depth 1 https://github.com/newtonlomar/ready-for-production-nodejs.git ~/rfp && cd ~/rfp
# B) from the dev machine (no repo access on the VM)
#    dev machine: git archive --format=tar.gz -o rfp-deploy.tgz HEAD showcase/deploy/k8s
#                 scp rfp-deploy.tgz user@vm:~ ; on VM: mkdir -p ~/rfp && tar -xzf rfp-deploy.tgz -C ~/rfp && cd ~/rfp
git rev-parse --short HEAD 2>/dev/null; ls showcase/deploy/k8s
```

Then (owner confirms):

```bash
sudo k3s kubectl apply -f showcase/deploy/k8s/namespace.yaml
sudo k3s kubectl -n rfp-park create secret generic park-secrets \
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -base64 32 | tr -d '\n=/+' | cut -c1-40)" \
  --from-literal=REDIS_PASSWORD="$(openssl rand -base64 32 | tr -d '\n=/+' | cut -c1-40)" \
  --from-literal=PARK_APP_PASSWORD="$(openssl rand -base64 32 | tr -d '\n=/+' | cut -c1-40)" \
  --from-literal=COOKIE_SECRET="$(openssl rand -hex 32)"
sudo k3s kubectl -n rfp-park get secret park-secrets -o jsonpath='{.data}' | sed 's/:"[^"]*"/:"***"/g'
```

Note: the passwords are interpolated into `DATABASE_URL` / `REDIS_URL` (`$(POSTGRES_PASSWORD)`), so the generator strips
`= / +` to keep them URL-safe; `openssl rand -hex 24` (as in the README) is equally fine. Keys: `POSTGRES_PASSWORD` (admin, used only by Postgres and the `migrate` Job), `PARK_APP_PASSWORD` (the `park_api` login the API uses, created by the Job, RLS applies), `COOKIE_SECRET` (visitor cookie HMAC, required in production). If the Secret already exists, recreate it with all four keys and `kubectl -n rfp-park delete job migrate` before re-applying (Jobs are immutable). Check `secret.example.yaml` for
any other required key before creating; if it lists more keys, add them the same way.

You should see: `namespace/rfp-park created`, `secret/park-secrets created`, and key names only in the last command. **Do not ask the owner to paste secret values.** If they accidentally do, rotate: delete and recreate the secret, then note Postgres keeps its original password inside the PVC (see rollback).

Rollback: `sudo k3s kubectl -n rfp-park delete secret park-secrets` (safe before first Postgres start). After Postgres has
initialised its data dir the password lives in the PVC; changing the secret alone will break auth. Either `ALTER USER` inside postgres or
delete the PVC (data loss, confirm).

## Step 3 - Pin images and apply manifests

Pick the tag. Ask the owner for the latest green run of the "Park images" workflow on `main` and its commit short SHA;
the images are `ghcr.io/newtonlomar/rfp-park-{api,worker,web}:sha-<short>`. Prefer `sha-<short>` over `latest` so rollbacks are
deterministic. Check that the images exist and are pullable **before** applying:

```bash
TAG=sha-abc1234   # owner replaces
for n in api worker web; do sudo k3s crictl pull ghcr.io/newtonlomar/rfp-park-$n:$TAG; done
```

If a pull fails with `unauthorized` / `denied`: the GHCR package is private. Preferred fix (owner, in the browser):
GitHub profile -> Packages -> `rfp-park-<name>` -> Package settings -> Change visibility -> Public (do for all three; they contain no secrets). Alternative: a pull secret
(token with `read:packages`, never pasted to you):

```bash
sudo k3s kubectl -n rfp-park create secret docker-registry ghcr-pull \
  --docker-server=ghcr.io --docker-username=<github-user> --docker-password='<PAT>'
# then add imagePullSecrets: [{name: ghcr-pull}] to the three pod specs (needs a manifest change; report back, do not hack the repo from the VM)
```

Pin tags in the kustomization (on the VM checkout; do not commit it from the VM):

```bash
cd ~/rfp/showcase/deploy/k8s
for n in api worker web; do
  sed -i "/name: rfp-park-$n\$/,/newTag:/ s|newTag: .*|newTag: $TAG|" kustomization.yaml
done
grep -n 'newTag' kustomization.yaml
cd ~/rfp
sudo k3s kubectl kustomize showcase/deploy/k8s | grep -E '^\s+image:'
```

You should see three `newTag: sha-...` lines and rendered images `ghcr.io/newtonlomar/rfp-park-*:sha-...`. (If `kustomize` is installed, `kustomize edit set image rfp-park-api=ghcr.io/newtonlomar/rfp-park-api:$TAG` is the cleaner way. `k3s kubectl` ships kustomize for `-k`/`kustomize` but not `edit`.)

Dry-run, then apply (owner confirms):

```bash
sudo k3s kubectl apply -k showcase/deploy/k8s --dry-run=server
sudo k3s kubectl apply -k showcase/deploy/k8s
sudo k3s kubectl -n rfp-park rollout status statefulset/postgres --timeout=180s
for d in redis api web worker; do sudo k3s kubectl -n rfp-park rollout status deploy/$d --timeout=180s; done
sudo k3s kubectl -n rfp-park get pods,svc,pvc -o wide
```

You should see: all pods `Running`/`Ready` (postgres 1/1, redis 1/1, api 2/2, web 1/1, worker 1/1), PVCs `Bound`
(storage class `local-path`), Services `web` ClusterIP and `web-nodeport` `8080:30080/TCP`.

Local NodePort check from the VM (before touching Caddy):

```bash
curl -sI http://127.0.0.1:30080/ | head -5
curl -s http://127.0.0.1:30080/health
```

Expect `HTTP/1.1 200` and the web Caddy's security headers (CSP, nosniff, etc.); `/health` proxied to the API.

Troubleshooting:

| Symptom                                  | Diagnose                                                              | Fix                                                                                                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ImagePullBackOff` / `ErrImagePull`      | `kubectl -n rfp-park describe pod <p>` (Events)                       | `unauthorized`: package private -> make public or pull secret. `not found`: wrong tag, check the workflow run produced that SHA. `no match for platform`: non-amd64 VM.                                   |
| `CrashLoopBackOff`                       | `kubectl -n rfp-park logs <p> --previous`                             | Postgres: bad password / permissions on the PV. API: env missing (secret keys), DB unreachable. Read-only FS errors: report, manifests need a writable mount.                                             |
| `CreateContainerConfigError`             | `describe pod`                                                        | Missing secret `park-secrets` or key.                                                                                                                                                                     |
| Pod `Forbidden ... violates PodSecurity` | `kubectl -n rfp-park get events`                                      | A manifest regressed under `restricted`; report to the owner, do not relax the namespace label.                                                                                                           |
| PVC `Pending`                            | `kubectl -n rfp-park describe pvc`; `kubectl -n kube-system get pods` | `local-path-provisioner` not running, or no disk. Check `df -h /var/lib/rancher`.                                                                                                                         |
| Pods `Pending` (Insufficient memory/cpu) | `describe pod`                                                        | Reduce replicas (`kubectl -n rfp-park scale deploy/api --replicas=1`) or bigger VM.                                                                                                                       |
| Readiness probe failing                  | `describe pod`, logs                                                  | The API/web may still be starting; wait 60 s; the API readiness probe is `/ready` (checks PostgreSQL); a 503 there means the DB is unreachable or migrations have not run (check the `migrate` Job logs). |
| Web 502 on `/api`                        | `kubectl -n rfp-park logs deploy/web`                                 | NetworkPolicy or API down; check `get endpoints api`.                                                                                                                                                     |

Rollback: `sudo k3s kubectl delete -k showcase/deploy/k8s` removes workloads, Services, NetworkPolicies **and the
namespace**; PVCs live in the namespace, so this deletes Postgres/Redis data. Confirm explicitly. To keep data, instead
`kubectl -n rfp-park scale deploy --all --replicas=0` and `scale statefulset/postgres --replicas=0`.

## Step 4 - Host Caddy, DNS, HTTPS

Start from the Step 0 findings. Do not modify the other apps' blocks.

1. Back up: `sudo cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%F)`.
2. Show the owner the block from `showcase/deploy/caddy/ready-for-production.caddy` and the exact insertion
   (append at the end, or a new file under their `import` dir). Notes about the block: `log { output file /var/log/caddy/ready-for-production.log }` needs
   `/var/log/caddy` writable by the `caddy` user (`sudo mkdir -p /var/log/caddy && sudo chown caddy:caddy /var/log/caddy`); if
   the other apps log elsewhere or the global config sets logging differently, ask to drop or adapt the `log` block. If the Caddyfile has a global `servers { trusted_proxies ...}` or uses
   `header` defaults, make sure they do not conflict. A site block with the same hostname twice makes `validate` fail.
3. Append (owner confirms), e.g.:

```bash
sudo tee -a /etc/caddy/Caddyfile >/dev/null < ~/rfp/showcase/deploy/caddy/ready-for-production.caddy
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

You should see `Valid configuration`. Only then:

```bash
sudo systemctl reload caddy     # or: sudo caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
sudo journalctl -u caddy -n 40 --no-pager
```

Watch the log for certificate obtainment for the new hostname (`certificate obtained successfully`). Requires: DNS A record to this VM, inbound 80/443 open.
`reload` is graceful and does not drop the other apps' connections. Docker-Caddy variant: edit the mounted Caddyfile and run
`docker exec <caddy> caddy validate --config /etc/caddy/Caddyfile` then `docker exec <caddy> caddy reload --config /etc/caddy/Caddyfile` (and see the decision table about reaching 127.0.0.1:30080).

Checks (from the VM or the owner's laptop):

```bash
dig +short A ready-for-production.newtonlomar.com.br
curl -sI https://ready-for-production.newtonlomar.com.br/ | head -20
curl -s https://ready-for-production.newtonlomar.com.br/health
curl -sv https://ready-for-production.newtonlomar.com.br/ -o /dev/null 2>&1 | grep -E 'SSL connection|TLSv|subject:|issuer:|expire'
```

You should see: `HTTP/2 200`; `strict-transport-security: max-age=31536000; includeSubDomains` (from host Caddy); the
web Caddy's CSP, `x-content-type-options: nosniff`, `cross-origin-opener-policy`, `permissions-policy`; **no** `server:` header; TLS 1.3 (`TLSv1.3`), certificate from Let's Encrypt (or ZeroSSL).

**NodePort must not be public.** From a different machine (not the VM):

```bash
curl -m 5 -sI http://<VM_PUBLIC_IP>:30080/ ; echo "exit=$?"
nc -zvw3 <VM_PUBLIC_IP> 30080
```

Expected: timeout / connection refused (`curl` exit 28 or 7; `nc` fails). If you get an HTTP response, 30080 is exposed:
stop and fix with the firewall alternative from Step 1 before declaring success. Also check 6443 and 10250 from outside the same way: `nc -zvw3 <VM_PUBLIC_IP> 6443` must fail; if reachable, close it at the provider security group.

Real client IP check (the API trusts XFF only from pod/service CIDRs; chain: host Caddy -> web Caddy -> api):

```bash
curl -s https://ready-for-production.newtonlomar.com.br/health >/dev/null
sudo k3s kubectl -n rfp-park logs deploy/api --tail=20
```

Ask the owner to compare the logged client address with their own public IP (`curl -4 ifconfig.me`; they may redact to the first two octets). If every request shows a
`10.42.x.x` address, `TRUST_PROXY` CIDRs or the XFF chain are wrong: report it (this is an API/manifest fix, not a VM hack). If the cluster CIDRs were changed from `10.42.0.0/16,10.43.0.0/16`, update `k8s/api.yaml`.

Rollback: restore `Caddyfile.bak-<date>` and `sudo caddy validate ... && sudo systemctl reload caddy`. The other apps are unaffected throughout.

## Step 5 - Smoke test and rollback plan

Owner checklist (browser, plus a phone if possible):

- [ ] `https://ready-for-production.newtonlomar.com.br` loads the 3D park (or the text-mode / WebGL fallback) without console errors (DevTools console clean; CSP violations would show up here).
- [ ] The Main Gate panel shows the connection as `https` with `TLS 1.3`.
- [ ] Ticket Booth: a ticket can be requested; reload and see consistent behavior.
- [ ] `/docs` opens the API docs; `/health` returns OK.
- [ ] Reloading the page repeatedly does not trigger a rate-limit for a single visitor (confirms the real IP reaches the API).
- [ ] `kubectl -n rfp-park get pods` shows 0 restarts after 10 minutes; `kubectl -n rfp-park top pods` (metrics-server) within limits.
- [ ] The two other apps still respond.
- [ ] Certificate valid and HSTS present (`curl -sI`).

Known gaps by design (do not treat as failures): worker has no probe;
the worker does not yet read `DATABASE_URL` / `REDIS_URL` and Redis is not part of `/ready`; Umami, guestbook and Control Tower not deployed.

Rollback plan (cheapest first, each needs confirmation):

1. Remove the site from Caddy (restore backup, reload). Public traffic stops; the cluster is untouched.
2. Scale to zero: `kubectl -n rfp-park scale deploy --all --replicas=0`.
3. `sudo k3s kubectl delete -k ~/rfp/showcase/deploy/k8s` (loses Postgres/Redis data).
4. `sudo /usr/local/bin/k3s-uninstall.sh` (removes K3s entirely). Only if the owner wants it gone; Docker and the other apps remain.

## Continuous deploys (after the first)

New CI image -> new `sha-<short>`:

```bash
# Option A: imperative (fast; the cluster drifts from the checkout until you re-pin)
NEW=sha-def5678
sudo k3s kubectl -n rfp-park set image deploy/api api=ghcr.io/newtonlomar/rfp-park-api:$NEW
sudo k3s kubectl -n rfp-park set image deploy/web web=ghcr.io/newtonlomar/rfp-park-web:$NEW
sudo k3s kubectl -n rfp-park set image deploy/worker worker=ghcr.io/newtonlomar/rfp-park-worker:$NEW
# (container names: confirm with: kubectl -n rfp-park get deploy -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.spec.template.spec.containers[*].name}{"\n"}{end}')

# Option B: declarative (preferred): git pull, re-run the sed from Step 3 with the new tag, then
sudo k3s kubectl apply -k showcase/deploy/k8s

sudo k3s kubectl -n rfp-park rollout status deploy/api
```

Undo: `sudo k3s kubectl -n rfp-park rollout undo deploy/api` (and `web`, `worker`); history with `rollout history deploy/api`.
`rollout undo` only reverts Deployments; the StatefulSet (postgres) has `rollout undo` too but data migrations are not reversible by it.
Keep the previous `sha-` tag written down. Database migrations (once they exist) must be backward compatible for one release.

Optional future: GitOps (Flux or Argo CD) pointing at `showcase/deploy/k8s` with image automation on `sha-*` tags; or a
CI job that SSHes with a deploy key restricted to `kubectl set image`. Not needed for the first deploy; do not propose
it unless the owner asks.

Disk hygiene on the VM:

- `sudo k3s crictl images` lists cached images; `sudo k3s crictl rmi --prune` removes images **not used by any running
  container** (safe for running pods; the next rollout re-pulls what it needs; confirm with the owner because rollback
  images not in use are removed too, so a rollback then needs a re-pull from GHCR).
- The kubelet already garbage-collects images: it starts at `image-gc-high-threshold` (default 85% disk usage) and
  frees down to `image-gc-low-threshold` (default 80%). To tune in K3s: `kubelet-arg: ["image-gc-high-threshold=70", "image-gc-low-threshold=60"]` in `/etc/rancher/k3s/config.yaml` then `sudo systemctl restart k3s` (brief cluster restart; pods keep running).
- Watch: `df -h /var/lib/rancher`, `sudo du -sh /var/lib/rancher/k3s/agent/containerd`, local-path volumes in `/var/lib/rancher/k3s/storage`, journald size, `/var/log/caddy` (rolled at 10 MiB x5).
- Docker's own images/volumes are separate: `docker system df`. Never run `docker system prune` for the owner without explicit confirmation; the other apps use Docker.

## Message templates (the owner pastes these back to you)

Step output:

```text
STEP <n> OUTPUT
Command(s) run: <block name or "as given">
Result: OK | DIFFERENT | ERROR
Redacted: yes (passwords/tokens/other-app hostnames removed)
--- output ---
<paste>
--- notes ---
<anything odd you noticed>
```

Approval:

```text
APPROVED STEP <n>: run as proposed.   (or)   NOT YET: <reason / question>
```

Destructive confirmation:

```text
CONFIRMED DESTRUCTIVE: <exact action, e.g. "delete namespace rfp-park incl. Postgres data">
```

Environment answers (Step 0 extras):

```text
Provider: <...>   Provider firewall: <yes/no, ports open>   Repo public: <yes/no>   GHCR packages public: <yes/no>
Caddy runs as: <systemd | docker>   Caddyfile path: <...>   Other apps: <2, domains redacted>
```

Problem report:

```text
STEP <n> PROBLEM: <symptom>
kubectl -n rfp-park get pods -o wide:  <paste>
kubectl -n rfp-park describe pod <name> (Events section only): <paste>
kubectl -n rfp-park logs <pod> --previous --tail=50: <paste, redacted>
```

## Uncertain items to confirm at run time

- Exact K3s release to pin (look it up on the day).
- `nodeport-addresses=127.0.0.0/8` behavior on the chosen release: verify with Step 4 external/loopback tests.
- The nft guard rule chain placement; prefer a provider security group.
- Caddy-in-Docker reachability of 127.0.0.1:30080.
- Container names for `set image` are `api`, `web`, `worker` in the current manifests; re-check with the jsonpath command if they change.
