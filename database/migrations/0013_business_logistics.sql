-- Local business inventories and scheduled resource transport between the central warehouse and enterprises.
CREATE TABLE business_inventories (
  business_id TEXT NOT NULL REFERENCES businesses(id),
  resource_id TEXT NOT NULL REFERENCES resources(id),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK(reserved_quantity >= 0 AND reserved_quantity <= quantity),
  PRIMARY KEY(business_id, resource_id)
);

CREATE INDEX idx_business_inventories_resource ON business_inventories(resource_id, business_id);

CREATE TABLE logistics_transfers (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  resource_id TEXT NOT NULL REFERENCES resources(id),
  direction TEXT NOT NULL CHECK(direction IN ('TO_BUSINESS','TO_CENTRAL')),
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  fee INTEGER NOT NULL DEFAULT 0 CHECK(fee >= 0),
  status TEXT NOT NULL DEFAULT 'IN_TRANSIT' CHECK(status IN ('IN_TRANSIT','WAITING_SPACE','DELIVERED')),
  departure_at INTEGER NOT NULL,
  arrives_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(owner_id, idempotency_key)
);

CREATE INDEX idx_logistics_owner_status ON logistics_transfers(owner_id, status, arrives_at);
CREATE INDEX idx_logistics_business ON logistics_transfers(business_id, created_at DESC);
