# 09 — Production CLI

```mermaid
flowchart LR
  User --> Parse[Parse and validate args]
  Parse --> Confirm[Explicit confirmation]
  Confirm --> Action[Domain command]
  Action --> Exit[Stable exit code]
```

Treat command arguments as untrusted input. The example code is intentionally small: `src` only provides `requireArgument`, which fails clearly when a required argument is missing. It does not implement `--help`, `--yes`, JSON output or exit-code handling; those are practices to add in your own CLI.

When you do, parse arguments with `node:util` `parseArgs` and `strict: true`, so unknown flags are rejected instead of ignored. Use predictable exit codes, JSON output when automation needs it, and a `--yes` flag only for explicitly documented destructive actions. When running child processes, pass arguments as an array (for example `execFile('git', [ref])`), never as a shell string. Never leak secrets in errors or process arguments; use stdin or environment variables with care.

Further reading: [Node CLI applications](https://nodejs.org/en/learn/command-line/run-nodejs-scripts-from-the-command-line) and [OWASP command injection](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html).
