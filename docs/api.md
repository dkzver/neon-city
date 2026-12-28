# API v1

- POST `/api/v1/auth/telegram` — verify Telegram initData and issue session.
- GET `/api/v1/player/me` — authenticated profile and wallet.
- GET `/api/v1/city/map?districtId=neon-central` — district and plots.
- GET `/api/v1/plots/:id` — plot details.
- POST `/api/v1/plots/:id/purchase` — purchase; requires `Idempotency-Key`.
- GET `/api/v1/catalog` — server-owned building and resource catalogs.

Errors: `{ success:false, error:{ code } }`.
