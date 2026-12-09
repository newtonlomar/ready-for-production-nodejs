# Security review process

A repeatable process for periodic security reviews. Each review leaves a report in [`docs/security-reviews/`](security-reviews/) so the history is kept. For reporting a vulnerability, see [SECURITY.md](../SECURITY.md).

## When

- Before each release.
- After a big feature (new service, new auth flow, new deploy target).
- At least once a quarter.
- After a CVE is disclosed in a dependency or base image we use.

## Roles

- **Reviewer**: runs the steps and writes the report. Should not be the only author of the code under review when someone else is available.
- **Maintainer**: triages findings, merges fixes, publishes the release.

On a small team one person can hold both roles; note that in the report.

## Steps

### 1. Scope and threat model refresh

List what changed since the last review (`git log <last-review-commit>..HEAD`). Re-check the trust boundaries:

- Browser to Caddy to API to Postgres and Redis.
- The worker and the queue it consumes.
- CI and the supply chain: workflows, actions, npm dependencies, base images.
- Deploy docs: what they disclose about real infrastructure.

Update [ARCHITECTURE.md](ARCHITECTURE.md) if a boundary moved.

### 2. Automated scans

Run each in a disposable container. Record tool versions in the report.

```bash
# Secrets over the full git history
docker run --rm -v "$PWD:/repo:ro" zricethezav/gitleaks:v8.28.0 git /repo --redact

# Vulnerabilities, misconfigurations and secrets in the working tree
# (pin the tag; bump it deliberately and record it in the report)
docker run --rm -v "$PWD:/repo:ro" aquasec/trivy:0.69.1 fs --scanners vuln,misconfig,secret \
  --skip-dirs /repo/node_modules /repo

# Dependencies
npm audit --omit=dev
npm audit
```

Findings suppressed in `.trivyignore.yaml` must have a reason and an expiry date. Review every entry.

### 3. Manual review checklist

**API**

- Authentication and authorization on every route; object-level checks (no IDOR).
- Session handling: cookie flags, expiry, rotation, logout.
- CSRF protection on state-changing requests.
- Rate limits on login and other abuse-prone routes.
- Input validation at the boundary; error responses do not leak internals.
- SQL is parameterized; row-level security (RLS) policies cover every tenant table.

**Web**

- DOM XSS: no `innerHTML` with untrusted data; check new `textContent`/template code.
- Content Security Policy and other security headers (Caddy config).
- No secrets or internal URLs in the shipped bundle.

**Worker**

- Job payloads are validated; failures do not leak data; no unbounded retries.

**Infrastructure as code**

- Dockerfiles: pinned base images, non-root user, no secrets in layers.
- Compose: dropped capabilities, no published ports that should be internal.
- Kubernetes: `securityContext` (non-root, read-only root filesystem, no privilege escalation, dropped capabilities) and NetworkPolicies for both ingress and egress.

**CI**

- Workflow `permissions` are minimal.
- Actions pinned to a commit SHA.
- No untrusted `${{ }}` values (issue titles, branch names, PR bodies) interpolated into `run:` steps.

**Docs**

- No real hostnames, IPs, account IDs or credentials of real servers. Use placeholders.
- No advice that would be insecure if copied as is.

### 4. Triage

Give each finding one severity. Use [CVSS v4.0](https://www.first.org/cvss/v4-0/) as a reference, not a rule.

| Severity | Meaning                                                                           |
| -------- | --------------------------------------------------------------------------------- |
| Critical | Remote compromise or data breach with little effort, no authentication needed.    |
| High     | Serious impact (account takeover, cross-tenant data access) with some conditions. |
| Medium   | Real impact but needs unusual conditions, or limited impact.                      |
| Low      | Minor impact or hardening gap that is hard to exploit.                            |
| Info     | No direct risk; best-practice note or defense in depth.                           |

Each finding ends as fixed, accepted (with rationale and revisit date) or deferred (with an issue).

### 5. Fix

- One atomic [Conventional Commit](https://www.conventionalcommits.org/) per finding, for example `fix(api): reject unsigned session cookies`.
- Add a test that would have caught it.
- Never commit exploit details for an unfixed issue. Use a private advisory until the fix is released.

### 6. Verify

- `npm run check`.
- Bring the stack up locally with Compose and run the smoke tests.
- Re-run the scans from step 2; they should be clean or explained.

### 7. Record

- Copy [`security-reviews/TEMPLATE.md`](security-reviews/TEMPLATE.md) to `docs/security-reviews/YYYY-MM-DD.md` and fill it in.
- Add a "Security" entry to the CHANGELOG for the release.

### 8. Release

Publish one release per review, so the fixes ship together and the report can reference a tag.

## What never goes into the public report

- Exploitable details of anything not yet fixed. Use a private advisory instead.
- Details of real servers: hostnames, IP addresses, ports, accounts, paths, versions of the live deployment.
- Secrets, tokens or personal data, even expired ones.
