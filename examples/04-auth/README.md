# 04 — Authentication and authorization

```mermaid
flowchart LR
  Browser -->|secure HttpOnly session| API
  API --> Auth[Password verification]
  Auth --> Sessions[(PostgreSQL / Redis session)]
  API --> Policy[Authorization policy]
```

Use Node `crypto.scrypt` with a unique random salt for password storage; never encrypt passwords. The example’s `password.ts` uses a 16-byte random salt and `timingSafeEqual` for verification. Hashes use scrypt N=2^17, r=8, p=1 (the OWASP minimum, with `maxmem` set explicitly), and the parameters are stored inside the hash string (`scrypt$N=…,r=…,p=…$salt$key`), so older hashes, including the legacy `salt:key` format, still verify and the cost can be raised later. On a successful login, call `needsRehash(stored)` and, if true, store a fresh `hashPassword(password)`. Stored parameters are capped (N ≤ 2^20) so a tampered row cannot force huge allocations. See the [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Prefer opaque, revocable server-side sessions for browser applications. Session ids should be opaque random values, for example `randomBytes(32).toString('base64url')`, never derived from user data. `session-cookie.ts` builds the cookie: `Secure` is on by default (opt out only for local development over plain HTTP), `maxAge` is optional, and the value is validated against the RFC 6265 cookie-octet set. Use the `__Host-` name prefix (for example `__Host-sid`), which makes browsers require `Secure`, `Path=/` and no `Domain`. This repository uses scrypt because it is built into Node.js; Argon2id is the OWASP first choice when you can add a dependency. JWTs are useful only when their issuer, audience, algorithms, key rotation, expiry, and revocation strategy are explicit. Authorization is checked for every resource, not inferred from login.

Further reading: [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
