CREATE TABLE users (
  id TEXT PRIMARY KEY,
  telegram_id TEXT NOT NULL UNIQUE,
  username TEXT,
  display_name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'ru',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','BLOCKED'))
);
CREATE TABLE wallets (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  credits INTEGER NOT NULL DEFAULT 0 CHECK(credits >= 0),
  neon INTEGER NOT NULL DEFAULT 0 CHECK(neon >= 0),
  updated_at INTEGER NOT NULL
);
CREATE TABLE districts (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  width INTEGER NOT NULL, height INTEGER NOT NULL, config_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE plots (
  id TEXT PRIMARY KEY, district_id TEXT NOT NULL REFERENCES districts(id),
  plot_number INTEGER NOT NULL, grid_x INTEGER NOT NULL, grid_y INTEGER NOT NULL,
  land_type TEXT NOT NULL, base_price INTEGER NOT NULL CHECK(base_price >= 0),
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','OWNED','AUCTION')),
  owner_id TEXT REFERENCES users(id),
  UNIQUE(district_id, plot_number), UNIQUE(district_id, grid_x, grid_y)
);
CREATE INDEX idx_plots_owner ON plots(owner_id);
CREATE INDEX idx_plots_district ON plots(district_id, status);
CREATE TABLE plot_ownership (
  id TEXT PRIMARY KEY, plot_id TEXT NOT NULL REFERENCES plots(id),
  owner_id TEXT NOT NULL REFERENCES users(id), acquired_at INTEGER NOT NULL, released_at INTEGER
);
CREATE UNIQUE INDEX idx_plot_active_owner ON plot_ownership(plot_id) WHERE released_at IS NULL;
CREATE TABLE building_catalog (
  type TEXT PRIMARY KEY, name TEXT NOT NULL, base_cost INTEGER NOT NULL CHECK(base_cost >= 0),
  max_level INTEGER NOT NULL, config_json TEXT NOT NULL
);
CREATE TABLE buildings (
  id TEXT PRIMARY KEY, plot_id TEXT NOT NULL UNIQUE REFERENCES plots(id),
  building_type TEXT NOT NULL REFERENCES building_catalog(type), level INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'ACTIVE', created_at INTEGER NOT NULL
);
CREATE TABLE businesses (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id),
  building_id TEXT NOT NULL UNIQUE REFERENCES buildings(id), business_type TEXT NOT NULL,
  last_processed_at INTEGER NOT NULL, config_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE resources (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, category TEXT NOT NULL);
CREATE TABLE inventories (
  user_id TEXT NOT NULL REFERENCES users(id), resource_id TEXT NOT NULL REFERENCES resources(id),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK(reserved_quantity >= 0 AND reserved_quantity <= quantity),
  PRIMARY KEY(user_id, resource_id)
);
CREATE TABLE transactions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  currency TEXT NOT NULL CHECK(currency IN ('CREDITS','NEON')), amount INTEGER NOT NULL CHECK(amount != 0),
  type TEXT NOT NULL, reference_id TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX idx_transactions_user ON transactions(user_id, created_at);
CREATE TABLE idempotency_keys (
  user_id TEXT NOT NULL REFERENCES users(id), key TEXT NOT NULL, action TEXT NOT NULL,
  result_json TEXT, created_at INTEGER NOT NULL, PRIMARY KEY(user_id, key)
);
CREATE TABLE escrows (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  currency TEXT NOT NULL CHECK(currency IN ('CREDITS','NEON')), amount INTEGER NOT NULL CHECK(amount > 0),
  reference_type TEXT NOT NULL, reference_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','RELEASED','CAPTURED')),
  created_at INTEGER NOT NULL, UNIQUE(reference_type, reference_id, user_id)
);
CREATE TABLE auctions (
  id TEXT PRIMARY KEY, plot_id TEXT NOT NULL REFERENCES plots(id), seller_id TEXT NOT NULL REFERENCES users(id),
  starting_price INTEGER NOT NULL CHECK(starting_price > 0), current_price INTEGER NOT NULL CHECK(current_price >= 0),
  min_increment INTEGER NOT NULL CHECK(min_increment > 0), starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('SCHEDULED','ACTIVE','COMPLETED','CANCELLED','NO_BIDS')),
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_auctions_status ON auctions(status, ends_at);
CREATE TABLE auction_bids (
  id TEXT PRIMARY KEY, auction_id TEXT NOT NULL REFERENCES auctions(id),
  bidder_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL CHECK(amount > 0),
  escrow_id TEXT NOT NULL REFERENCES escrows(id), created_at INTEGER NOT NULL
);
CREATE TABLE production_recipes (
  id TEXT PRIMARY KEY, output_resource_id TEXT NOT NULL REFERENCES resources(id),
  output_quantity INTEGER NOT NULL CHECK(output_quantity > 0), duration_sec INTEGER NOT NULL CHECK(duration_sec > 0),
  config_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE recipe_inputs (
  recipe_id TEXT NOT NULL REFERENCES production_recipes(id), resource_id TEXT NOT NULL REFERENCES resources(id),
  quantity INTEGER NOT NULL CHECK(quantity > 0), PRIMARY KEY(recipe_id, resource_id)
);
CREATE TABLE production_jobs (
  id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id),
  recipe_id TEXT NOT NULL REFERENCES production_recipes(id), started_at INTEGER NOT NULL,
  completes_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'RUNNING' CHECK(status IN ('RUNNING','COMPLETED','CANCELLED'))
);
CREATE TABLE market_orders (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  resource_id TEXT NOT NULL REFERENCES resources(id), side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
  price INTEGER NOT NULL CHECK(price > 0), quantity INTEGER NOT NULL CHECK(quantity > 0),
  remaining_quantity INTEGER NOT NULL CHECK(remaining_quantity >= 0),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','PARTIALLY_FILLED','FILLED','CANCELLED','EXPIRED')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_market_book ON market_orders(resource_id, side, price, created_at, status);
CREATE TABLE market_trades (
  id TEXT PRIMARY KEY, buy_order_id TEXT NOT NULL REFERENCES market_orders(id),
  sell_order_id TEXT NOT NULL REFERENCES market_orders(id), buyer_id TEXT NOT NULL REFERENCES users(id),
  seller_id TEXT NOT NULL REFERENCES users(id), resource_id TEXT NOT NULL REFERENCES resources(id),
  price INTEGER NOT NULL CHECK(price > 0), quantity INTEGER NOT NULL CHECK(quantity > 0), created_at INTEGER NOT NULL
);
CREATE TABLE game_events (
  id TEXT PRIMARY KEY, district_id TEXT REFERENCES districts(id), actor_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL, payload_json TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TRIGGER trg_plot_purchase_guard
BEFORE UPDATE OF owner_id ON plots
WHEN OLD.owner_id IS NULL AND NEW.owner_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM wallets WHERE user_id = NEW.owner_id AND credits >= OLD.base_price
  ) THEN RAISE(ABORT, 'INSUFFICIENT_FUNDS') END;
END;
CREATE TRIGGER trg_plot_purchase_effects
AFTER UPDATE OF owner_id ON plots
WHEN OLD.owner_id IS NULL AND NEW.owner_id IS NOT NULL
BEGIN
  UPDATE wallets SET credits = credits - OLD.base_price, updated_at = CAST(unixepoch() * 1000 AS INTEGER)
  WHERE user_id = NEW.owner_id;
  INSERT INTO plot_ownership (id, plot_id, owner_id, acquired_at)
  VALUES (lower(hex(randomblob(16))), NEW.id, NEW.owner_id, CAST(unixepoch() * 1000 AS INTEGER));
  INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at)
  VALUES (lower(hex(randomblob(16))), NEW.owner_id, 'CREDITS', -OLD.base_price,
    'PLOT_PURCHASE', NEW.id, CAST(unixepoch() * 1000 AS INTEGER));
END;