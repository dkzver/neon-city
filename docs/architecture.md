# Architecture

D1 is authoritative for durable game state. Durable Objects provide district realtime rooms; they do not decide ownership, money, auction winners or trade settlement.

Telegram Mini App -> Worker API -> auth/session -> domain logic -> D1.
Realtime: Worker -> DistrictRoom Durable Object -> connected clients.

Invariants:
- Telegram identity comes only from verified initData.
- Client cannot set balances, ownership or item quantities.
- State-changing requests require idempotency keys.
- Plot purchase is a guarded SQL update; triggers debit wallet and append ownership + ledger records in the same SQLite statement.
- Realtime messages are notifications, not authority.

Planned domains: auctions/escrow, production, market order book, admin, Telegram Stars.
