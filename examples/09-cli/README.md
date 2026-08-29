# 09 — Production CLI

```mermaid
flowchart LR
  User --> Parse[Parse and validate args]
  Parse --> Confirm[Explicit confirmation]
  Confirm --> Action[Domain command]
  Action --> Exit[Stable exit code]
```

Treat command arguments as untrusted input. Support `--help`, predictable exit codes, JSON output when automation needs it, and `--yes` only for explicitly documented destructive actions. Never leak secrets in errors or process arguments; use stdin or environment variables with care.

Further reading: [Node CLI applications](https://nodejs.org/en/learn/command-line/run-nodejs-scripts-from-the-command-line) and [OWASP command injection](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html).
