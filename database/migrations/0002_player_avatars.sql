CREATE TABLE player_avatars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  district_id TEXT NOT NULL REFERENCES districts(id),
  grid_x INTEGER NOT NULL,
  grid_y INTEGER NOT NULL,
  facing TEXT NOT NULL DEFAULT 'S',
  appearance_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_player_avatars_district ON player_avatars(district_id);
