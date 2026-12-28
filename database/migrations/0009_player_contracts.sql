CREATE TABLE player_contracts (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES users(id),
  seller_id TEXT REFERENCES users(id),
  resource_id TEXT NOT NULL REFERENCES resources(id),
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  unit_price INTEGER NOT NULL CHECK(unit_price > 0),
  total_escrow INTEGER NOT NULL CHECK(total_escrow > 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACCEPTED','COMPLETED','CANCELLED','EXPIRED')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  completed_at INTEGER,
  CHECK(seller_id IS NULL OR seller_id != buyer_id)
);

CREATE INDEX idx_player_contracts_open
  ON player_contracts(status, resource_id, expires_at, created_at);
CREATE INDEX idx_player_contracts_buyer
  ON player_contracts(buyer_id, status, created_at DESC);
CREATE INDEX idx_player_contracts_seller
  ON player_contracts(seller_id, status, created_at DESC);
