-- Public player-owned charging and fuel stations.
CREATE TABLE player_service_stations (
  id TEXT PRIMARY KEY,
  plot_id TEXT NOT NULL UNIQUE REFERENCES plots(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  station_type TEXT NOT NULL CHECK(station_type IN ('ENERGY','FUEL')),
  stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
  capacity INTEGER NOT NULL DEFAULT 1000 CHECK(capacity > 0),
  idempotency_key TEXT NOT NULL,
  built_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_player_service_stations_type_stock ON player_service_stations(station_type, stock);
CREATE INDEX idx_player_service_stations_owner ON player_service_stations(owner_id);

CREATE TABLE station_restock_operations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  station_id TEXT NOT NULL REFERENCES player_service_stations(id),
  idempotency_key TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  cost INTEGER NOT NULL CHECK(cost >= 0),
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_station_restock_operations_station ON station_restock_operations(station_id, created_at);

CREATE TABLE station_service_sales (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  station_id TEXT NOT NULL REFERENCES player_service_stations(id),
  station_owner_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES player_vehicles(id),
  idempotency_key TEXT NOT NULL,
  fuel_type TEXT NOT NULL CHECK(fuel_type IN ('ENERGY','FUEL')),
  amount INTEGER NOT NULL CHECK(amount > 0),
  unit_price INTEGER NOT NULL CHECK(unit_price > 0),
  total_price INTEGER NOT NULL CHECK(total_price > 0),
  owner_payout INTEGER NOT NULL CHECK(owner_payout >= 0),
  created_at INTEGER NOT NULL,
  UNIQUE(customer_id, idempotency_key)
);
CREATE INDEX idx_station_service_sales_station ON station_service_sales(station_id, created_at);
