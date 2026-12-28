# Shared city events

NEON CITY has one global district event per UTC day. The active event is the same for every player and rotates deterministically by UTC day.

| Event | Shared goal | Reward per eligible player |
| --- | ---: | ---: |
| Огни степи · Степные Окраины | 80 successful avatar moves | 75 Credits |
| Пульс кузницы · Кузница | 10 successful constructions | 75 Credits |
| Ярмарка Нео-Улуса · Торговый тракт | 10 successful plot purchases | 75 Credits |

The event is collective: every qualifying server action advances one shared D1 counter and the acting player's personal contribution. A player must contribute at least one qualifying action and the city must reach the shared target before that player can claim the reward. Each player can claim once per event date.

## Server API

All endpoints require a valid Bearer session.

- `GET /api/v1/city/events` returns the shared progress, target, contributor count, the current player's contribution, claim state and next UTC reset.
- `POST /api/v1/city/events/claim` claims the shared reward after the global goal is complete and the player has contributed.

The Worker chooses the active event and reward. The Mini App cannot submit progress or a reward amount. Successful movement, plot purchase and construction actions update the shared event only when they match the active event's activity. Claims use a unique primary key on `(event_date, user_id)`; wallet credit and transaction creation occur only after the first successful claim insert.

## Database and deployment

Migration: `database/migrations/0005_citywide_events.sql`.

Apply all pending D1 migrations from the repository root:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
```

Then deploy the Worker:

```bash
pnpm --filter @neon/worker exec wrangler deploy
```

The Render static preview remains a local single-player demo. It cannot aggregate activity across browsers or accounts. Real shared progress and rewards require the D1 migration and deployed Cloudflare Worker.
