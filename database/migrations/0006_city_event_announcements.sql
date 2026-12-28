CREATE TABLE city_event_announcements (
  event_date TEXT NOT NULL,
  milestone_pct INTEGER NOT NULL CHECK(milestone_pct IN (25, 50, 75, 100)),
  event_code TEXT NOT NULL,
  progress INTEGER NOT NULL CHECK(progress >= 0),
  target INTEGER NOT NULL CHECK(target > 0),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(event_date, milestone_pct)
);

CREATE INDEX idx_city_event_announcements_date
  ON city_event_announcements(event_date, created_at);
