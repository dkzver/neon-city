# Building upgrades

Building levels use the existing `buildings.level` and `building_catalog.max_level` columns. No additional schema migration is required.

## Rules

- Every building type can be upgraded by its owner while its state is ACTIVE.
- Maximum level comes from `building_catalog.max_level` (currently level 10).
- Upgrade price is `ceil(base_cost × current_level × 0.75)` Credits.
- The Worker settles accrued building economy before applying an upgrade. Time elapsed before the upgrade is paid at the old level; future accrual uses the new level.
- Base income, maintenance and passive resource output scale linearly with building level.
- Production recipe duration is reduced by 5.5% per level above level 1 using `ceil(base_duration / (1 + (level - 1) × 0.055))`, with a 60-second minimum.
- An already-running production job keeps its original completion timestamp. The new speed applies to jobs started after the upgrade.
- Upgrades are permanent; there is no downgrade or refund.

## API

`POST /api/v1/buildings/:id/upgrade`

The authenticated player must own the building. The Worker checks the current level, max level, ACTIVE state and Credits balance, then updates the building, wallet and transaction ledger in one D1 batch.

Success returns the new level, maximum level, paid cost, next upgrade price, updated balance and production speed bonus.

Errors: `BUILDING_NOT_FOUND`, `BUILDING_INACTIVE`, `BUILDING_MAX_LEVEL`, `INSUFFICIENT_FUNDS`, `BUILDING_UPGRADE_CONFLICT`.

## Client

The economy panel shows an upgrade action and price for each owned building. At maximum level it displays a max-level state. After a successful upgrade the displayed level, wallet and production queue snapshot are refreshed.

The Render static demo does not execute upgrades; authoritative upgrades require the Cloudflare Worker and D1 backend.
