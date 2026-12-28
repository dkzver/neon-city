CREATE TABLE city_event_daily (
  event_date TEXT PRIMARY KEY,
  event_code TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress >= 0),
  target INTEGER NOT NULL CHECK(target > 0),
  reward_per_player INTEGER NOT NULL CHECK(reward_per_player > 0),
  updated_at INTEGER NOT NULL
);

CREATE TABLE city_event_contributions (
  event_date TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contribution INTEGER NOT NULL DEFAULT 0 CHECK(contribution >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(event_date, user_id)
);

CREATE TABLE city_event_claims (
  event_date TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_credits INTEGER NOT NULL CHECK(reward_credits > 0),
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY(event_date, user_id)
);

CREATE INDEX idx_city_event_contributions_date
  ON city_event_contributions(event_date, contribution);
