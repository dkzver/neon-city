# City events

NEON CITY rotates one district event per UTC day. Rotation is deterministic and identical for every player:

1. **Огни степи** — complete 8 avatar moves; reward: 120 Credits; district: Степные Окраины.
2. **Пульс кузницы** — construct one building; reward: 180 Credits; district: Кузница.
3. **Ярмарка Нео-Улуса** — purchase one plot; reward: 140 Credits; district: Торговый тракт.

The Worker selects the event from the UTC day number. Progress is read from the same server-authoritative daily activity counters used by daily contracts. The Mini App does not submit progress or reward values.

## API

- `GET /api/v1/city/events` returns the active event, district, progress, claim state and next UTC reset timestamp.
- `POST /api/v1/player/daily-missions/:code/claim` claims either a daily contract or the current city event. The Worker resolves the reward from its own catalog and checks the D1 activity counters before crediting the wallet.

City-event claims use the existing `player_daily_mission_claims` table and the unique key `(user_id, mission_date, mission_code)`. A player can claim a given event only once per UTC date. Event rewards are credited through the same conditional D1 batch as daily mission rewards.

The Render preview uses the same rotation and local demo counters. Server-backed events require migration `0004_daily_missions.sql` and deployment of the Cloudflare Worker; publishing the static Render site does not deploy the Worker or migrate D1.
