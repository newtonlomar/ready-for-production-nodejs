# 06 — WebSockets and Server-Sent Events

```mermaid
flowchart LR
  Browser -->|SSE: server to client| API
  Browser <-->|WebSocket: duplex| Gateway
  Gateway --> Broker[(Redis / pub-sub)]
```

Use SSE for one-way browser updates: it is HTTP, reconnects naturally, and is easier to operate. Use WebSockets only for genuine duplex interaction. Authenticate during the handshake, authorize every subscription, bound message size and per-client queues, send heartbeats, and apply backpressure; a slow client must not consume unbounded memory.

Further reading: [MDN SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) and [OWASP WebSocket security](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
