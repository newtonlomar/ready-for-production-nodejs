# 04 — Authentication and authorization

```mermaid
flowchart LR
  Browser -->|secure HttpOnly session| API
  API --> Auth[Password verification]
  Auth --> Sessions[(PostgreSQL / Redis session)]
  API --> Policy[Authorization policy]
```

Use Node `crypto.scrypt` with a unique random salt for password storage; never encrypt passwords. The example’s `password.ts` uses a 16-byte random salt and `timingSafeEqual` for verification. Prefer opaque, revocable server-side sessions for browser applications. JWTs are useful only when their issuer, audience, algorithms, key rotation, expiry, and revocation strategy are explicit. Authorization is checked for every resource, not inferred from login.

Further reading: [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
