CREATE TABLE city_treasury (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  credits INTEGER NOT NULL DEFAULT 0 CHECK(credits >= 0),
  updated_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO city_treasury (id, credits, updated_at) VALUES (1, 0, 0);

CREATE INDEX idx_market_orders_open_book
  ON market_orders(resource_id, side, status, price, created_at);
CREATE INDEX idx_market_trades_history
  ON market_trades(resource_id, created_at DESC);
