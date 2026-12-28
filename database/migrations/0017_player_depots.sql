-- Player-owned logistics depots and idempotent upgrade ledger.
CREATE TABLE player_depots (
  id TEXT PRIMARY KEY,
  plot_id TEXT NOT NULL UNIQUE REFERENCES plots(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  level INTEGER NOT NULL DEFAULT 1 CHECK(level BETWEEN 1 AND 5),
  idempotency_key TEXT NOT NULL,
  built_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_player_depots_owner ON player_depots(owner_id);

CREATE TABLE depot_upgrade_operations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  depot_id TEXT NOT NULL REFERENCES player_depots(id),
  idempotency_key TEXT NOT NULL,
  from_level INTEGER NOT NULL,
  to_level INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_depot_upgrade_operations_depot ON depot_upgrade_operations(depot_id, created_at);
