-- Fuel/charge capacities and exactly-once consumption per delivered shipment.
ALTER TABLE logistics_vehicle_catalog ADD COLUMN fuel_type TEXT NOT NULL DEFAULT 'ENERGY' CHECK(fuel_type IN ('ENERGY','FUEL'));
ALTER TABLE logistics_vehicle_catalog ADD COLUMN fuel_capacity INTEGER NOT NULL DEFAULT 100 CHECK(fuel_capacity > 0);
ALTER TABLE logistics_vehicle_catalog ADD COLUMN fuel_per_trip INTEGER NOT NULL DEFAULT 5 CHECK(fuel_per_trip > 0);

UPDATE logistics_vehicle_catalog SET fuel_type = 'ENERGY', fuel_capacity = 100, fuel_per_trip = 5 WHERE code = 'DRONE';
UPDATE logistics_vehicle_catalog SET fuel_type = 'ENERGY', fuel_capacity = 200, fuel_per_trip = 10 WHERE code = 'VAN';
UPDATE logistics_vehicle_catalog SET fuel_type = 'FUEL', fuel_capacity = 500, fuel_per_trip = 25 WHERE code = 'TRUCK';

ALTER TABLE player_vehicles ADD COLUMN fuel INTEGER NOT NULL DEFAULT 100 CHECK(fuel >= 0);
UPDATE player_vehicles SET fuel = COALESCE(
  (SELECT fuel_capacity FROM logistics_vehicle_catalog WHERE code = player_vehicles.vehicle_code), 100
);

CREATE TABLE vehicle_fuel_operations (
  id TEXT PRIMARY KEY,
  transfer_id TEXT NOT NULL UNIQUE REFERENCES logistics_transfers(id),
  vehicle_id TEXT NOT NULL REFERENCES player_vehicles(id),
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_vehicle_fuel_operations_vehicle ON vehicle_fuel_operations(vehicle_id, created_at);

CREATE TABLE vehicle_refuel_operations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES player_vehicles(id),
  idempotency_key TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  cost INTEGER NOT NULL CHECK(cost >= 0),
  fuel_type TEXT NOT NULL CHECK(fuel_type IN ('ENERGY','FUEL')),
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_vehicle_refuel_operations_vehicle ON vehicle_refuel_operations(vehicle_id, created_at);
