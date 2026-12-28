-- Idempotency records for player road upgrades.
CREATE TABLE road_upgrade_operations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  road_id TEXT NOT NULL REFERENCES road_segments(id),
  idempotency_key TEXT NOT NULL,
  from_level INTEGER NOT NULL,
  to_level INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_road_upgrade_operations_road ON road_upgrade_operations(road_id, created_at);
