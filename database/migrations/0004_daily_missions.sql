CREATE TABLE player_daily_activity (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_date TEXT NOT NULL,
  steps INTEGER NOT NULL DEFAULT 0 CHECK(steps >= 0),
  land_purchases INTEGER NOT NULL DEFAULT 0 CHECK(land_purchases >= 0),
  buildings INTEGER NOT NULL DEFAULT 0 CHECK(buildings >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, activity_date)
);

CREATE TABLE player_daily_mission_claims (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mission_date TEXT NOT NULL,
  mission_code TEXT NOT NULL,
  reward_credits INTEGER NOT NULL CHECK(reward_credits > 0),
  claimed_at INTEGER NOT NULL,
  UNIQUE(user_id, mission_date, mission_code)
);

CREATE INDEX idx_daily_mission_claims_user_date
  ON player_daily_mission_claims(user_id, mission_date);
