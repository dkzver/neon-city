-- Shared player warehouse capacity and upgrade progression.
CREATE TABLE player_warehouses (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  level INTEGER NOT NULL DEFAULT 1 CHECK(level BETWEEN 1 AND 10),
  created_at INTEGER NOT NULL,
  last_automation_at INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO player_warehouses (user_id, level, created_at)
SELECT id, 1, created_at FROM users;

CREATE INDEX idx_player_warehouses_level ON player_warehouses(level);
CREATE INDEX idx_player_warehouses_automation ON player_warehouses(last_automation_at, user_id);
