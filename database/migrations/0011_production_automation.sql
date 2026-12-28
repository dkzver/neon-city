-- Player-controlled automation for production lines.
ALTER TABLE businesses
  ADD COLUMN auto_enabled INTEGER NOT NULL DEFAULT 0 CHECK(auto_enabled IN (0,1));

ALTER TABLE businesses
  ADD COLUMN auto_recipe_id TEXT REFERENCES production_recipes(id);

CREATE INDEX idx_businesses_auto_production
  ON businesses(owner_id, auto_enabled) WHERE auto_enabled = 1;
