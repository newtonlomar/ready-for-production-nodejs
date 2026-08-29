# Security policy

This is an educational repository, but its examples must not normalize insecure shortcuts.

- Commit exact dependency versions and the root `package-lock.json`.
- Install with `npm ci`; do not run lifecycle scripts during install (`.npmrc`).
- Run `npm run audit:prod` before merging or publishing. A non-zero result blocks the change.
- Review every new direct dependency: maintainer reputation, release activity, install scripts, license, transitive tree, and current advisory status.
- Never commit `.env` files, secrets, generated coverage, or build output.
- Use environment-specific allowlists for browser origins; never reflect arbitrary origins with credentials.

Report a vulnerability privately to the maintainers. Do not open a public issue containing exploit details.

Further reading: [npm security best practices](https://docs.npmjs.com/security), [OWASP dependency management](https://cheatsheetseries.owasp.org/cheatsheets/Dependency_Graph_Security_Cheat_Sheet.html), and [CISA SBOM guidance](https://www.cisa.gov/sbom).
