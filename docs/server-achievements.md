# Server-side starter achievements

The starter tutorial rewards are authoritative Worker/D1 operations, not client-side balance edits.

## Achievement rules

| Code | Unlock condition | Reward |
| --- | --- | ---: |
| `first_steps` | The authenticated player's persisted avatar has moved away from spawn (10, 5). | 100 Credits |
| `land_owner` | The player owns at least one plot. | 250 Credits |
| `first_build` | The player owns a plot containing a building. | 500 Credits |

The Worker checks these conditions after successful movement, plot purchase, and construction. It inserts the unique `(user_id, achievement_code)` record first; only a newly inserted row can update the wallet and append an `ACHIEVEMENT_REWARD` transaction. Repeated calls therefore cannot pay the same achievement twice.

## API

- `GET /api/v1/player/achievements` — returns unlocked achievements and the authoritative Credits balance.
- The achievement check runs automatically after the three relevant successful game actions. The client cannot submit an achievement code or reward amount.

## Database migration

Apply `database/migrations/0003_player_achievements.sql` after migrations 0001 and 0002.

Local:

```bash
pnpm db:migrate:local
```

Remote D1 (from `apps/worker`):

```bash
pnpm exec wrangler d1 migrations apply neon-city-db --remote
```

Then deploy the Worker:

```bash
pnpm exec wrangler deploy
```

The repository's Render preview is a static demo and does not deploy this Cloudflare Worker or apply D1 migrations. Do not treat the server rewards as active in production until the remote migration and Worker deployment have both completed.

## Operational note

The first-step milestone currently uses the existing configured spawn coordinate (10, 5). If spawn locations become district-specific, replace this with a persisted per-player tutorial milestone or a district spawn lookup before changing the spawn configuration.
