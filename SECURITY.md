# Security policy

This is an educational repository, but its examples must not normalize insecure shortcuts. It is maintained by volunteers, so the response times below are targets, not guarantees.

## Reporting a vulnerability

Report privately through GitHub Private Vulnerability Reporting: <https://github.com/newtonlomar/ready-for-production-nodejs/security/advisories/new>.

Never report a vulnerability in a public issue, pull request or discussion.

Please include:

- What is affected: file, example or showcase component, and the commit or release.
- Steps to reproduce, or a minimal proof of concept.
- The impact you expect (what an attacker gains) and any conditions required.
- A suggested fix, if you have one.
- Whether you want to be credited in the advisory, and under what name.

## Supported versions

Only the latest release and `main` receive security fixes.

## What to expect

- Acknowledgement within 5 business days.
- Triage (confirmed or not, with a severity) within 10 business days.
- A fix target of 90 days for high and critical issues. Lower severities are fixed on a best-effort basis.
- Coordinated disclosure: we agree on a publication date with you, and publish a GitHub advisory once a fix is released.
- Credit in the advisory if you want it.

## Scope

In scope:

- Code in this repository: `examples/`, `showcase/`, CI workflows, Dockerfiles, Kubernetes manifests.
- Documentation that gives insecure advice.

The public demo of `showcase/` is in scope only for vulnerabilities in this project's code. Out of scope:

- Denial of service and load testing.
- Automated scanning at volume.
- Social engineering or phishing of maintainers or visitors.
- The hosting provider, the CDN, and other services on the same host.

If you reach another visitor's data, stop, do not keep or share it, and report it.

## Safe harbor

If you act in good faith and follow this policy, we will not pursue legal action against you or ask for you to be prosecuted. Good faith means: you avoid privacy violations, data destruction and service disruption, you only use the access you need to demonstrate the issue, and you give us reasonable time to fix it before disclosing.

## Reviews

Maintainers run periodic security reviews. The process is in [docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md).

## Security expectations for contributors

See also [CONTRIBUTING.md](CONTRIBUTING.md).

- Commit exact dependency versions and the root `package-lock.json`.
- Install with `npm ci`; do not run lifecycle scripts during install (`.npmrc`).
- Run `npm run audit:prod` before merging or publishing. A non-zero result blocks the change.
- Review every new direct dependency: maintainer reputation, release activity, install scripts, license, transitive tree, and current advisory status.
- Never commit `.env` files, secrets, generated coverage, or build output.
- Use environment-specific allowlists for browser origins; never reflect arbitrary origins with credentials.

Further reading: [npm security best practices](https://docs.npmjs.com/security), [OWASP dependency management](https://cheatsheetseries.owasp.org/cheatsheets/Dependency_Graph_Security_Cheat_Sheet.html), and [CISA SBOM guidance](https://www.cisa.gov/sbom).
