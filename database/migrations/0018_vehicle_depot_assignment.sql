-- Assign each logistics vehicle to one owned depot.
ALTER TABLE player_vehicles ADD COLUMN depot_id TEXT REFERENCES player_depots(id);
CREATE INDEX idx_player_vehicles_depot ON player_vehicles(depot_id, status);
