# Production chains

Migration: `database/migrations/0010_production_chains.sql`.

The production system uses D1 as the authority for building ownership, input inventory, production jobs and output inventory. A player receives a business record when constructing a building. Existing owned buildings are backfilled by the migration.

## Recipes

| Production building | Recipe | Inputs | Output | Duration |
| --- | --- | --- | --- | ---: |
| FACTORY | Component assembly | 2 METAL + 1 ENERGY | 1 COMPONENTS | 5 min |
| OFFICE | Electronics manufacturing | 2 COMPONENTS + 2 ENERGY | 1 ELECTRONICS | 10 min |
| SHOP | Goods packaging | 1 COMPONENTS + 1 ELECTRONICS | 2 GOODS | 7 min |

Recipes are catalogued in `production_recipes` and `recipe_inputs`. Allowed building types are stored in recipe `config_json`.

## Job lifecycle

1. Player selects an owned ACTIVE business and an available recipe.
2. The Worker checks all inputs against unreserved inventory in that business's local warehouse and verifies that the business has no RUNNING job.
3. Input resources are consumed in one conditional D1 inventory update. A single active job is enforced by a partial unique index on `production_jobs(business_id)`.
4. The job runs for its recipe duration. The Mini App displays remaining time.
5. After `completes_at`, the owner collects the output. The Worker conditionally changes the job from RUNNING to COMPLETED and credits the business-local inventory in the same D1 batch.
6. A completed job cannot be collected twice.

There is one production slot per business. Jobs are not cancelled after start; this avoids ambiguous refunds of already-consumed inputs. Building upgrades reduce the duration of newly started jobs by 5.5% per level above level 1 (minimum 60 seconds). An already-running job keeps its original completion timestamp. Output quantity does not yet scale with level.

## API

All endpoints require an authenticated Telegram session.

- `GET /api/v1/production` — owned production businesses, recipes, job history and inventory.
- `POST /api/v1/production/jobs` — start a job. JSON: `{ "businessId": "...", "recipeId": "recipe-components" }`.
- `POST /api/v1/production/jobs/:id/collect` — collect completed output.

Errors include `INSUFFICIENT_INPUTS_OR_PRODUCTION_BUSY`, `RECIPE_NOT_AVAILABLE_FOR_BUILDING`, `PRODUCTION_NOT_READY` and `PRODUCTION_ALREADY_COLLECTED`.

## Database setup and deployment

The migration inserts the core resource rows before adding recipe foreign keys. The regular resource seed now uses `INSERT OR IGNORE`, so the normal sequence remains safe:

```bash
pnpm db:migrate:local
pnpm db:seed:local
```

For a previously seeded remote D1 database, apply migrations in order and then deploy the Worker:

```bash
pnpm --filter @neon/worker exec wrangler d1 migrations apply neon-city-db --remote
pnpm --filter @neon/worker exec wrangler deploy
```

The Render preview is a static demo. It explains that real production queues are disabled there. Production requires the Cloudflare Worker and D1 schema.

## Automatic production

Migration: `database/migrations/0011_production_automation.sql`.

Each business has an optional `auto_enabled` flag and selected `auto_recipe_id`. The owner enables automation from the production panel and chooses one recipe supported by that building type.

When the owner opens or refreshes the production snapshot, the authenticated Worker advances enabled lines:
1. If the active job has reached its completion time, the Worker conditionally marks it COMPLETED and adds its output to inventory.
2. If the line is now idle, the Worker checks the selected recipe and unreserved inventory.
3. Inputs are consumed only when every ingredient is available, the business is still owned by the player and ACTIVE, automation is still enabled, and no RUNNING job exists.
4. A new job is inserted with a duration adjusted for the building level.
5. If ingredients are missing, automation remains enabled and waits for a later production snapshot request. No resources are consumed.

The Worker also runs a Cloudflare Cron Trigger every minute and advances up to 100 owners per tick, ordered by the oldest automation timestamp. The cursor rotates fairly, so large populations are processed over successive ticks while production continues offline. The UI polls the production snapshot every 15 seconds for a current view; opening the panel also advances that player's lines immediately. Disabling automation does not cancel or refund the current job; it allows that job to finish but prevents the next cycle from starting. Manual production remains available when automation is disabled.

API: `POST /api/v1/production/businesses/:id/automation` with `{ "enabled": true, "recipeId": "recipe-components" }`. The authenticated Worker verifies ownership, building state and recipe compatibility. The scheduled Worker trigger is configured in `apps/worker/wrangler.jsonc` (`* * * * *`).

## Player warehouse

Migration: `database/migrations/0012_player_warehouses.sql`.

Every player has one shared central warehouse. Capacity is measured in resource units across all inventory rows, including reserved stock:
- Level 1: 1,000 units.
- Each level adds 500 units.
- Maximum level: 10 (5,500 units).
- Upgrade cost: 3,000 Credits × current level.

The economy panel shows used and total capacity. Upgrades are server-authoritative and debit Credits with a transaction ledger entry. The API is `GET /api/v1/player/warehouse` and `POST /api/v1/player/warehouse/upgrade`.

Capacity is checked for every inventory inflow:
- passive resource output from buildings;
- completed manual and automated production;
- player contract delivery (delivery is rejected if the buyer has no free space);
- player market fills (a buy order remains open until the buyer has room).

Completed automated jobs remain pending while the warehouse is full; they are not marked complete and their output is not lost. Manual collection returns `WAREHOUSE_FULL`. Reserved resources still occupy capacity. Production inputs and outgoing deliveries free capacity when consumed or shipped.

Passive building resource output is not accumulated as a backlog when the warehouse is full; that resource portion of the settled period is forfeited, while the building's Credits income is still settled.


## Local business storage

Production inputs are consumed from the enterprise's own local stock, and completed goods stay there until transported to the central warehouse. See `docs/business-logistics.md` for transfer fees, travel time, idempotency and capacity behavior.
