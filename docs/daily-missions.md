# Daily missions

Daily missions use UTC calendar days. Progress is recorded by the Worker in D1 and is not trusted from Mini App input.

## Missions

| Code | Objective | Reward |
| --- | --- | ---: |
| `walk_5` | Complete five successful avatar moves | 50 Credits |
| `buy_land` | Purchase one plot during the UTC day | 100 Credits |
| `build_today` | Construct one building during the UTC day | 150 Credits |

The catalog is defined in `apps/worker/src/index.ts`. Progress is incremented only after a successful server-side action:
- avatar movement: `steps`
- plot purchase: `land_purchases`
- building construction: `buildings`

## API

All routes require a valid Bearer session.

- `GET /api/v1/player/daily-missions` returns the current UTC date, next reset timestamp, progress, and claim status.
- `POST /api/v1/player/daily-missions/:code/claim` claims a completed mission and returns the updated Credits balance.

The Mini App never sends a reward amount. The Worker looks up the mission reward, verifies progress against D1 activity, and performs the claim in a D1 batch. A unique key on `(user_id, mission_date, mission_code)` prevents duplicate claims; the wallet update and transaction insert are conditional on the first successful claim insert.

## Database

Migration: `database/migrations/0004_daily_missions.sql`.

Apply all pending migrations to the remote D1 database from the repository root:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
```

Then deploy the Worker:

```bash
pnpm --filter @neon/worker exec wrangler deploy
```

The static Render preview runs in demo mode and stores demo daily progress and claims in browser localStorage. It does not exercise the D1 endpoints. Server-authoritative daily missions become active only after the migration and Worker deployment.

## Shared district events

Shared city events are a separate system documented in [city-events.md](./city-events.md). They use migration `0005_citywide_events.sql`, the `/api/v1/city/events` endpoints and their own claim ledger. They are not claimed through the daily-mission endpoint.
