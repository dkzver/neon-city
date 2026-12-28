CREATE TABLE player_achievements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  achievement_code TEXT NOT NULL,
  reward_credits INTEGER NOT NULL CHECK(reward_credits >= 0),
  unlocked_at INTEGER NOT NULL,
  UNIQUE(user_id, achievement_code)
);
CREATE INDEX idx_player_achievements_user ON player_achievements(user_id, unlocked_at);
