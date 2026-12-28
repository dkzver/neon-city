-- Public player-owned vehicle repair workshops.
CREATE TABLE player_repair_workshops (
  id TEXT PRIMARY KEY,
  plot_id TEXT NOT NULL UNIQUE REFERENCES plots(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  component_stock INTEGER NOT NULL DEFAULT 0 CHECK(component_stock >= 0),
  component_capacity INTEGER NOT NULL DEFAULT 200 CHECK(component_capacity > 0),
  idempotency_key TEXT NOT NULL,
  built_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_player_repair_workshops_owner ON player_repair_workshops(owner_id);

CREATE TABLE repair_workshop_restock_operations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  workshop_id TEXT NOT NULL REFERENCES player_repair_workshops(id),
  idempotency_key TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);

CREATE TABLE repair_workshop_service_sales (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  workshop_id TEXT NOT NULL REFERENCES player_repair_workshops(id),
  workshop_owner_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES player_vehicles(id),
  idempotency_key TEXT NOT NULL,
  components_used INTEGER NOT NULL CHECK(components_used > 0),
  restored_condition INTEGER NOT NULL CHECK(restored_condition > 0),
  unit_price INTEGER NOT NULL CHECK(unit_price > 0),
  total_price INTEGER NOT NULL CHECK(total_price > 0),
  owner_payout INTEGER NOT NULL CHECK(owner_payout >= 0),
  created_at INTEGER NOT NULL,
  UNIQUE(customer_id, idempotency_key)
);
CREATE INDEX idx_repair_workshop_sales_workshop ON repair_workshop_service_sales(workshop_id, created_at);
