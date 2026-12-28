-- Player-built road segments on owned, empty plots.
CREATE TABLE road_segments (
  id TEXT PRIMARY KEY,
  plot_id TEXT NOT NULL UNIQUE REFERENCES plots(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  level INTEGER NOT NULL DEFAULT 1 CHECK(level BETWEEN 1 AND 5),
  idempotency_key TEXT NOT NULL,
  built_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);
CREATE INDEX idx_road_segments_owner ON road_segments(owner_id);
CREATE INDEX idx_road_segments_level ON road_segments(level);
