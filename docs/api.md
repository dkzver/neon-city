# API v1

All endpoints except Telegram authentication and the short-lived realtime WebSocket upgrade require a signed Bearer session.

- POST `/api/v1/auth/telegram` — verify Telegram initData and issue session.
- GET `/api/v1/player/me` — authenticated profile, wallet and persistent avatar.
- POST `/api/v1/player/avatar/move` — move avatar by one grid cell; body: `{"x":10,"y":5}`.
- POST `/api/v1/realtime/ticket` — issue a 60-second WebSocket ticket.
- GET `/api/v1/realtime/:districtId?ticket=...` — upgrade to district realtime room.
- GET `/api/v1/city/map?districtId=neon-central` — district, plots and saved avatars.
- GET `/api/v1/plots/:id` — plot details.
- POST `/api/v1/plots/:id/purchase` — purchase; requires `Idempotency-Key`.
- GET `/api/v1/catalog` — server-owned building and resource catalogs.

Avatar movement is server-validated against district bounds and one-cell movement rules. D1 stores the durable position; Durable Objects only broadcast accepted movement events.

Errors: `{ success:false, error:{ code } }`.
