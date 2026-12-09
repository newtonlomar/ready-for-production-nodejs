# Contributing

Thanks for helping! Issues and pull requests are welcome in **English or Portuguese**.

Small and focused beats big and clever: one fix or one idea per pull request.

## Ways to help

- **Report a bug.** Open an issue with the _Bug report_ template. Say what you did, what you expected and what happened, and include the browser or device if it's about the park.
- **Suggest an example or a ride.** Use the _Example request_ template. Say which production concept it would teach.
- **Fix text or a translation.** The park's on-screen text lives in [`showcase/web/src/ui/locales/`](showcase/web/src/ui/locales/): `en.ts` and `pt-BR.ts`. Change both together, so neither language falls behind. In Portuguese, keep the terms Brazilian developers already say in English (request, cache hit, rate limit, headers…).
- **Improve the docs.** Docs that have a `humans/` and an `LLMs/` side are kept in sync. If you change one side, update the other in the same pull request.
- **Write code.** For anything bigger than a small fix, open an issue first so we can agree on the approach before you spend the time.

## Found a vulnerability?

**Don't open a public issue.** Report it privately through the repository's **Security → Report a vulnerability** tab. See [SECURITY.md](SECURITY.md). Maintainers: the periodic review process is in [docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md).

## Set up locally

You need Git, [Docker with Compose](https://docs.docker.com/get-docker/) and Node.js **24.23.0** (see [`.nvmrc`](.nvmrc)).

```sh
git clone <your-fork-url> && cd ready-for-production-nodejs
npm ci --ignore-scripts
cp .env.example .env   # then replace the placeholder secrets
```

- **Examples:** `docker compose up --build`, then open `http://localhost:3000/health`.
- **The park (showcase):**
  ```sh
  cd showcase/deploy
  cp .env.example .env   # then replace the placeholder secrets
  docker compose up --build
  ```
  Then open `http://localhost:8080`.

## Before you open a pull request

```sh
npm run check       # format, lint, typecheck and tests
npm run audit:prod  # production dependency advisories (blocks on any finding)
```

Then fill in the pull request template's checklist. CI runs the same checks, plus a secret scan and, for park images, a Trivy scan and a smoke test.

## House rules

- **Tests.** A behavior change comes with a readable test that would have caught the problem.
- **Commits.** Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(web): keep the countdown unit on one line`. Keep them atomic: one logical change per commit.
- **Dependencies.** Every new one needs:
  - an exact version (no `^` or `~`);
  - a passing advisory check;
  - a short note in the relevant README explaining why it is needed.
- **Install scripts.** Lifecycle scripts stay disabled during install (see [`.npmrc`](.npmrc)).
- **Secrets.** Never commit secrets, `.env` files, coverage or build output.
- **GitHub Actions.** Actions are pinned by commit SHA, not by tag.
- **Trivy exceptions.** They go in [`.trivyignore.yaml`](.trivyignore.yaml), only for CVEs that have no fix and don't affect us. Each one needs a `statement` explaining why, and an `expired_at` at most 90 days away.
- **Untrusted input.** Validate it, and keep trust boundaries visible in the code and docs.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
