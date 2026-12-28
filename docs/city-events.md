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


## Milestone announcements and event archive

Migration: `database/migrations/0006_city_event_announcements.sql`.

When shared progress crosses 25%, 50%, 75% or 100%, the Worker writes one durable announcement per UTC event date and threshold. The announcement insert statements run in the same D1 batch as the progress increment. The primary key on `(event_date, milestone_pct)` prevents duplicate announcements if several players act concurrently or the client polls repeatedly.

- `GET /api/v1/city/events` now also returns the current event's milestone announcements.
- `GET /api/v1/city/events/history` returns the latest 14 daily event records and participant counts.
- The Mini App polls the event snapshot and archive every 15 seconds. Newly observed milestones open Batu's advisor panel with a contextual announcement.
- The archive is hidden in the local Render demo because that mode has no shared server history.

Apply migrations and deploy the Worker after configuring the D1 database:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
pnpm --filter @neon/worker exec wrangler deploy
```

The Render preview only publishes the frontend. Shared milestone announcements and event history remain inactive until migration 0006 and the updated Worker are deployed to Cloudflare.
