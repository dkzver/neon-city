-- Vehicle condition, accumulated wear and idempotent repair ledger.
ALTER TABLE player_vehicles ADD COLUMN condition INTEGER NOT NULL DEFAULT 100 CHECK(condition BETWEEN 0 AND 100);
CREATE TABLE vehicle_service_operations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES player_vehicles(id),
  idempotency_key TEXT NOT NULL,
  previous_condition INTEGER NOT NULL,
  restored_condition INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_vehicle_service_operations_vehicle ON vehicle_service_operations(vehicle_id, created_at);


-- Exactly-once wear application, even when two snapshots settle the same shipment concurrently.
CREATE TABLE vehicle_wear_operations (
  id TEXT PRIMARY KEY,
  transfer_id TEXT NOT NULL UNIQUE REFERENCES logistics_transfers(id),
  vehicle_id TEXT NOT NULL REFERENCES player_vehicles(id),
  wear INTEGER NOT NULL CHECK(wear > 0),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_vehicle_wear_operations_vehicle ON vehicle_wear_operations(vehicle_id, created_at);
