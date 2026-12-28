# Business logistics

Migration: `database/migrations/0013_business_logistics.sql`.

## Storage model

Every production business has its own inventory in `business_inventories`. Local storage capacity is derived from building level:
- Level 1: 500 resource units.
- Each building level adds 250 units.
- Production consumes inputs from the business-local inventory.
- Completed output is added to that same local inventory.
- Local inventory has its own reserved quantity and cannot be overdrawn.

The player's central warehouse remains in `inventories` and retains the separate warehouse capacity from migration 0012.

## Transfers

The player can dispatch resources in either direction:
- `TO_BUSINESS`: central warehouse → selected enterprise.
- `TO_CENTRAL`: enterprise → central warehouse.

A dispatch removes free stock from the source immediately and creates a cargo transfer. The cargo arrives after a simulated freight duration:
`90 + 30 × ceil(quantity / 100)` seconds.

Freight fee:
`5 + 2 × ceil(quantity / 100)` Credits.

The fee is debited with a ledger entry in the same guarded D1 batch as source-stock removal and transfer creation. Dispatch accepts a UUID `idempotencyKey`; the database enforces uniqueness per player so retries cannot create duplicate shipments or charges.

## Arrival and capacity

`GET /api/v1/logistics` settles due shipments before returning the logistics snapshot. If the destination has insufficient free capacity, the cargo remains in `WAITING_SPACE` and is retried on subsequent snapshots. Cargo is never discarded when a destination is full.

- `GET /api/v1/logistics` — central stock, enterprise storage and recent shipments.
- `POST /api/v1/logistics/transfers` — dispatch a shipment. JSON: `{ "businessId": "...", "resourceCode": "METAL", "quantity": 100, "direction": "TO_BUSINESS", "idempotencyKey": "UUID" }`.

Only the authenticated owner can dispatch resources to or from an enterprise. Inactive or foreign-owned businesses are rejected.

## Current simulation limits

Transport is currently abstracted as a freight timer and fee. There are no trucks, drivers, street routes, traffic, fuel, vehicle upgrades or physical cargo sprites yet. Those can be layered on this authoritative shipment model later.
