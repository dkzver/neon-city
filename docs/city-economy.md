# Building economy

Migration: `database/migrations/0007_building_economy.sql`.

## Current building rates

Rates are stored in `building_catalog.economy_json`; the client only displays them. The Worker reads these values when settling player-owned buildings.

| Building | Gross Credits/hour | Upkeep/hour | Net Credits/hour | Resource output/hour |
| --- | ---: | ---: | ---: | --- |
| SHOP — Neon Shop | 110 | 20 | 90 | — |
| FACTORY — Cyber Factory | 180 | 55 | 125 | 2 METAL |
| OFFICE — Data Office | 150 | 35 | 115 | 1 ELECTRONICS |
| POWER_PLANT — Power Plant | 130 | 50 | 80 | 3 ENERGY |

Rates multiply by building level. Only ACTIVE buildings produce income and resources.

## Settlement rules

- `GET /api/v1/player/economy` settles accrued economy for the authenticated player, then returns the authoritative balance, building rates and resource inventory.
- Accrual is calculated in whole hours. When the elapsed time is six hours or less, partial hours remain on the building's cursor and carry into the next settlement.
- Offline accrual is capped at six hours per settlement. If a player has been away longer than six hours, the cursor advances to the current time and only six hours are paid; any excess time is intentionally forfeited.
- Every building has its own `last_economy_at` cursor. A conditional update from the previous cursor makes concurrent requests safe: only the request that advances the cursor can credit the wallet, write the ledger transaction and add resource inventory.
- Net Credits are recorded as one `BUILDING_NET_INCOME` transaction per settled building. Gross revenue and upkeep are shown separately in the UI; the wallet receives their positive difference.
- Resource output is added to the player's `inventories` table in the same D1 batch as the settlement.

## Client

The Mini App refreshes the server economy snapshot once per minute and displays:
- gross hourly income;
- hourly maintenance;
- net hourly income;
- owned building count and per-building rates;
- stored METAL, ELECTRONICS and ENERGY.

The static Render demo displays rate estimates only. It does not grant passive Credits or resources locally.

## Deployment

Apply migration 0007 to the configured D1 database, then deploy the updated Worker:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
pnpm --filter @neon/worker exec wrangler deploy
```

The Render preview publishes the frontend only. The live economy requires both the remote D1 migration and the Cloudflare Worker deployment. No GitHub Actions workflow is required.
