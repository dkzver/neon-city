# Architecture

D1 is authoritative for durable game state. Durable Objects provide district realtime rooms; they do not decide ownership, money, auction winners or trade settlement.

Telegram Mini App -> Worker API -> auth/session -> domain logic -> D1.
Realtime: authenticated Worker routes -> DistrictRoom Durable Object -> connected clients.

Invariants:
- Telegram identity comes only from verified initData.
- Client cannot set balances, ownership or item quantities.
- State-changing economic requests require idempotency keys.
- Plot purchase is a guarded SQL update; triggers debit wallet and append ownership + ledger records.
- Avatar position is persisted in D1 and validated by the Worker; accepted movement is broadcast through the district Durable Object.
- Realtime messages are notifications, not authority.
- WebSocket upgrades use short-lived signed tickets rather than the long-lived session token in the URL.

Planned domains: auctions/escrow, production, market order book, admin, Telegram Stars.
