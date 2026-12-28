# Business logistics

Migrations: `0013_business_logistics.sql` through `0021_player_service_stations.sql` (apply in numeric order).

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

## Player-owned fleet

Every shipment must be assigned to one of the player's available vehicles. A vehicle can serve only one active shipment at a time. Dispatch reserves the vehicle and source cargo in the same guarded D1 batch; arrival or a `WAITING_SPACE` handoff releases the vehicle.

| Vehicle | Cargo capacity | Speed multiplier | Purchase price |
|---|---:|---:|---:|
| Cargo drone | 100 units | ×2.0 | 3,500 CR |
| Electric van | 500 units | ×1.0 | 8,000 CR |
| Heavy truck | 2,000 units | ×0.7 | 18,000 CR |

Travel time is the base freight duration divided by the vehicle speed multiplier, with a 30-second minimum. A shipment larger than the selected vehicle's capacity is rejected. Vehicles are purchased permanently and are not consumed by a trip. Purchases also accept a UUID idempotency key, preventing a retry from charging twice.

The fee is debited with a ledger entry in the same guarded D1 batch as source-stock removal and transfer creation. Dispatch accepts a UUID `idempotencyKey`; the database enforces uniqueness per player so retries cannot create duplicate shipments or charges.

## Arrival and capacity

`GET /api/v1/logistics` settles due shipments before returning the logistics snapshot. If the destination has insufficient free capacity, the cargo remains in `WAITING_SPACE` and is retried on subsequent snapshots. Cargo is never discarded when a destination is full.

- `GET /api/v1/logistics` — central stock, enterprise storage and recent shipments.
- `POST /api/v1/logistics/vehicles` — purchase a vehicle. JSON: `{ "vehicleCode": "DRONE", "idempotencyKey": "UUID" }`.
- `POST /api/v1/logistics/transfers` — dispatch a shipment. JSON: `{ "businessId": "...", "vehicleId": "...", "resourceCode": "METAL", "quantity": 100, "direction": "TO_BUSINESS", "idempotencyKey": "UUID" }`.

Only the authenticated owner can dispatch resources to or from an enterprise. Inactive or foreign-owned businesses are rejected.

## City map visualization

Active `IN_TRANSIT` shipments are rendered as moving vehicles on the PixiJS isometric map. The logistics API supplies each destination business' plot coordinates. If the player owns a depot, the oldest owned depot is used as the freight route origin and is shown on the city map. Players without a depot retain the simulated central origin at `(10, 0)`.

- `DRONE`: elevated hovering marker with rotor details.
- `VAN`: compact neon electric van.
- `TRUCK`: larger heavy freight vehicle.
- Marker position is interpolated from `departureAt` to `arrivesAt` using server timestamps.
- `TO_BUSINESS` travels from the depot to the business plot; `TO_CENTRAL` reverses the route.
- Vehicles are depth-sorted with plots and avatars so they appear within the isometric scene.

The map marker is a 2D PixiJS vector drawing, not a 3D model. Freight vehicles now follow a deterministic waypoint route: central depot → vertical avenue at grid X=10 → cross avenue at grid Y=5 → local connector to the business plot. Return trips use the reverse path. The two main avenues have a dark road bed, neon edge markings, dashed lane markers and a highlighted central junction. Local connectors are currently logical route segments, not individually built street assets; there is no traffic, collision, congestion or pathfinding system yet.

## Current simulation limits

Transport is currently abstracted as a freight timer and fee. The fleet is currently an economic simulation: vehicles have capacity, speed, ownership and availability, but there are no drivers, street routes, traffic, fuel, vehicle upgrades or physical cargo sprites yet. Those can be layered on this authoritative shipment model later.

## Player-built road infrastructure

Migration: `database/migrations/0015_player_roads.sql`.

Players can build a road segment on an owned plot if the plot has no building and no existing road segment. The initial construction cost is 1,200 Credits. The `road_segments` table stores the plot, owner, level and idempotency key. A unique constraint prevents duplicate construction on one plot and duplicate requests for one player/key.

Endpoint:
- `POST /api/v1/logistics/roads` with `{ plotId, idempotencyKey }`.
- `GET /api/v1/logistics` includes the player's `roads` and eligible `roadBuildSites`.

Road segments on the simulated freight corridor improve deliveries:
- Each route road level contributes +2.5% speed, capped at +50%.
- Each route road level reduces the logistics fee by 1 Credit, capped at 5 Credits.
- Roads outside the selected route do not affect that shipment.
- The route uses the selected depot → X=10/Y=5 avenue junction → destination waypoint corridor. The first owned depot is selected deterministically; without one, the simulated central depot at `(10, 0)` remains the origin.

Road segments can be upgraded to level 5. Upgrade costs scale with the current level: 900 CR from level 1, 1,800 CR from level 2, 2,700 CR from level 3, and 3,600 CR from level 4. Each level increases route speed bonus and fee discount as described above. A level-5 segment cannot be upgraded further.

Migration 0016 adds `road_upgrade_operations` to record idempotent upgrades. Endpoint:
- `POST /api/v1/logistics/roads/:id/upgrade` with `{ idempotencyKey }`.
- The server verifies ownership, current level, wallet balance and the level-5 cap. Wallet debit, ledger entry, road level change and idempotency record are issued as a guarded D1 batch.

Road segments are still player-owned markers on empty owned plots; there is no cross-player toll distribution, traffic simulation, depot placement or street pathfinding yet. Demo mode remains read-only for road construction and upgrades.


## Player-owned logistics depots

Migration: `database/migrations/0017_player_depots.sql`.

A player can build a depot on an owned plot that has no building, road segment or other depot. Initial construction costs 5,000 Credits and creates a level-1 depot with 2 parking slots. Every depot level adds 2 slots; levels are capped at 5. Upgrade costs scale by current level: 2,500 CR (L1→L2), 5,000 CR (L2→L3), 7,500 CR (L3→L4), and 10,000 CR (L4→L5).

Each player retains one starter parking slot, so existing vehicle owners are not locked out by the new system. Additional slots are summed across owned depots. Vehicle purchases are rejected with `VEHICLE_PARKING_FULL` when the fleet reaches capacity. The capacity check is part of the guarded wallet debit in the purchase batch, preventing a charge when parking is full.

Endpoints:
- `GET /api/v1/logistics` includes `depots`, `depotBuildSites`, `fleetCount` and `fleetCapacity`.
- `POST /api/v1/logistics/depots` with `{ plotId, idempotencyKey }` builds a depot.
- `POST /api/v1/logistics/depots/:id/upgrade` with `{ idempotencyKey }` upgrades it.

Build and upgrade operations have per-player idempotency keys and guarded wallet/ledger writes. Parking slots are a capacity limit; vehicle-to-depot assignment and depot-specific shipment routing are described below. Vehicle maintenance is now implemented; fuel remains a future stage. When a player owns at least one depot, the oldest owned depot becomes the route origin for their shipments and road-effect calculation; otherwise the fallback origin remains at grid (10, 0). Owned depots are rendered as small gold-roofed map structures.

## Vehicle-to-depot assignment

Migration: `database/migrations/0018_vehicle_depot_assignment.sql` adds nullable `player_vehicles.depot_id` and an index. Existing vehicles remain unassigned and continue to use the one included starter parking slot / oldest owned depot route fallback.

Endpoint: `POST /api/v1/logistics/vehicles/:id/assign` with `{ depotId }`. The server checks that the vehicle and depot belong to the same player, the vehicle is AVAILABLE, and the destination depot has a free slot. The capacity check is inside the guarded vehicle UPDATE. A vehicle in transit cannot be reassigned. The fleet snapshot includes `depotId` and `depotPlotNumber`; the UI allows assigning available vehicles from the fleet card.

A shipment now starts from the depot assigned to its selected vehicle. An unassigned vehicle uses the player's oldest depot, or the simulated central depot at `(10, 0)` when the player owns none. The transfer snapshot uses the same vehicle-specific origin so the PixiJS marker follows the server route.

## Vehicle wear and maintenance

Migration: `database/migrations/0019_vehicle_maintenance.sql` adds `player_vehicles.condition` (0–100, existing vehicles default to 100) and an idempotent `vehicle_service_operations` repair ledger.

Each successfully delivered shipment reduces condition by `4 + ceil(6 × cargoLoad / vehicleCapacity)` points (5–10 points for normal loads). A shipment waiting for destination storage does not add wear until it is actually delivered. Condition is clamped at zero. The unique `vehicle_wear_operations.transfer_id` ledger makes wear application exactly-once even if concurrent logistics snapshots attempt to settle the same shipment.

Travel speed is affected by condition: 70–100% uses full speed, 40–69% uses ×0.85, 1–39% uses ×0.65. A vehicle at 0% cannot be dispatched and returns `VEHICLE_NEEDS_REPAIR`.

Repair restores condition to 100%. Cost is 20 Credits per missing condition point; a completely worn vehicle costs 2,000 Credits to repair. Only AVAILABLE vehicles can be repaired. `POST /api/v1/logistics/vehicles/:id/repair` accepts `{ idempotencyKey }`; the wallet debit, condition restoration, transaction ledger and service-operation record are guarded together. The fleet snapshot includes current `condition`, and the UI shows a condition bar and repair control.

Depot repair slots remain a future stage; fuel and per-trip energy costs are implemented in the vehicle fuel section below.

## Vehicle fuel and charging

Migration: `database/migrations/0020_vehicle_fuel.sql` adds per-type fuel configuration to `logistics_vehicle_catalog`, current `player_vehicles.fuel`, an exactly-once `vehicle_fuel_operations` ledger per dispatched transfer, and an idempotent `vehicle_refuel_operations` ledger.

| Vehicle | Supply | Tank / charge | Consumption per dispatched shipment |
|---|---|---:|---:|
| Cargo drone | ENERGY | 100 | 5 ENERGY |
| Electric van | ENERGY | 200 | 10 ENERGY |
| Heavy truck | FUEL | 500 | 25 fuel units |

New vehicles start with a full tank. The fuel/charge cost is reserved and consumed atomically when a shipment is dispatched; a transfer waiting for destination storage has already consumed the trip's supply. A unique transfer ledger records the consumption once. Dispatch is rejected with `VEHICLE_NEEDS_REFUEL` when current fuel is below the next shipment's consumption.

Endpoint: `POST /api/v1/logistics/vehicles/:id/refuel` with `{ idempotencyKey }` fills an available vehicle to capacity. The personal system terminal charges 10 Credits per ENERGY unit and 12 Credits per FUEL unit. Public player-owned service stations are intentionally cheaper. The refuel operation is idempotent and debits Credits for both supply types; it does not consume central inventory. The operation cannot be repeated with the same key to charge twice. The fleet snapshot returns current fuel, capacity, supply type and per-shipment consumption; the UI shows a separate charge/fuel bar and a refuel action.

This is an abstract logistics fuel model: fuel is accounted for per delivered shipment rather than simulated continuously along individual road segments. Fuel is not yet produced by a player-owned refinery; truck fuel is purchased from the system station.

 
## Public player-owned service stations

Migration: `database/migrations/0021_player_service_stations.sql`.

Players can build a public charging station (`ENERGY`) or fuel station (`FUEL`) on an owned empty plot for 8,000 Credits. Each station has a 1,000-unit stock capacity and is listed in the city-wide logistics snapshot, including its coordinates, stock, price, and ownership flag.

| Station | Restock source | Customer price | Owner payout |
|---|---|---:|---:|
| Charging | Owner transfers ENERGY from central inventory | 6 CR / ENERGY | 80% of sale |
| Fuel | Owner buys stock for 4 CR / unit | 8 CR / unit | 80% of sale |

The platform retains the remaining 20% as a city service fee. For fuel, gross margin before the platform fee is 4 Credits per unit; the owner's payout is 6 Credits and city fee is 2 Credits. For charging, station stock is sourced from the owner's ENERGY inventory.

Endpoints:
- `POST /api/v1/logistics/service-stations` with `{ plotId, stationType, idempotencyKey }` builds a station.
- `POST /api/v1/logistics/service-stations/:id/restock` with `{ amount, idempotencyKey }` restocks an owned station. ENERGY stations consume unreserved central ENERGY; FUEL stations buy stock for 4 Credits per unit. Station capacity is enforced.
- `POST /api/v1/logistics/vehicles/:id/service-refuel` with `{ stationId, idempotencyKey }` services the caller's available vehicle at any public station of the matching fuel type. The service fills up to the lesser of vehicle tank space and station stock.

Sales, owner payouts, customer charges and stock deductions run in a guarded D1 batch. The station sales ledger has a unique customer/idempotency-key constraint. Restock operations are separately idempotent by owner and key. No sale can proceed if the vehicle is in service, station stock is insufficient, or the customer cannot pay. The public station directory is returned with `GET /api/v1/logistics`; the frontend provides build, restock and customer service controls.

Current scope: stations are city-wide service points and do not require a vehicle to be physically parked on the station plot. Station upgrades, maintenance bays, automatic restocking and service history UI remain future work.


## Public player-owned repair workshops

Migration: `database/migrations/0022_player_repair_workshops.sql`.

Players can build a public repair workshop on an owned empty plot for 12,000 Credits. The workshop stores up to 200 `COMPONENTS`; owners restock from unreserved central inventory in batches of up to 50. Each 10 condition points restored consume 1 component (rounded up). A workshop can repair another player's available vehicle instantly to 100 condition for 18 Credits per restored point. The owner receives 80% of the payment; the remaining 20% is the city service fee. For comparison, the system repair terminal costs 20 Credits per condition point.

Endpoints:
- `POST /api/v1/logistics/repair-workshops` with `{ plotId, idempotencyKey }` builds a workshop.
- `POST /api/v1/logistics/repair-workshops/:id/restock` with `{ amount, idempotencyKey }` moves up to 50 unreserved `COMPONENTS` from the owner's central inventory into workshop stock.
- `POST /api/v1/logistics/vehicles/:id/service-repair` with `{ workshopId, idempotencyKey }` repairs the caller's vehicle at a public workshop. The workshop owner cannot use their own workshop for self-service; their existing system repair action remains available.

The repair sale, stock consumption, customer debit, owner payout, vehicle condition update and both wallet ledger entries are guarded in one D1 batch. Unique customer/idempotency-key and owner/idempotency-key constraints prevent duplicate service and restock operations. Workshops are included in the city logistics snapshot, shown on the map and excluded from all other construction-site queries.

Current scope: repair is instant, workshops do not yet have service-bay queues, levels, automatic restocking or a detailed public service-history screen. The Worker and migration must be deployed/applied before real server-side transactions are available; the Render preview remains demo mode.