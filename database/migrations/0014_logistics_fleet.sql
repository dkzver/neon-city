-- Player-owned logistics fleet. A vehicle can carry one active shipment at a time.
CREATE TABLE logistics_vehicle_catalog (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cargo_capacity INTEGER NOT NULL CHECK(cargo_capacity > 0),
  speed_multiplier REAL NOT NULL CHECK(speed_multiplier > 0),
  purchase_cost INTEGER NOT NULL CHECK(purchase_cost >= 0)
);

INSERT OR IGNORE INTO logistics_vehicle_catalog (code,name,cargo_capacity,speed_multiplier,purchase_cost) VALUES
  ('DRONE','Грузовой дрон',100,2.0,3500),
  ('VAN','Электрофургон',500,1.0,8000),
  ('TRUCK','Тяжёлый грузовик',2000,0.7,18000);

CREATE TABLE player_vehicles (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  vehicle_code TEXT NOT NULL REFERENCES logistics_vehicle_catalog(code),
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','IN_SERVICE')),
  purchased_at INTEGER NOT NULL,
  UNIQUE(owner_id,idempotency_key)
);

CREATE INDEX idx_player_vehicles_owner_status ON player_vehicles(owner_id,status);

ALTER TABLE logistics_transfers ADD COLUMN vehicle_id TEXT REFERENCES player_vehicles(id);
CREATE INDEX idx_logistics_vehicle_status ON logistics_transfers(vehicle_id,status);
