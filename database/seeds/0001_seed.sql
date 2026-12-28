INSERT INTO districts (id, slug, name, width, height, config_json) VALUES ('neon-central', 'neon-central', 'Neon Central', 20, 10, '{"theme":"neon","camera":"isometric"}');
INSERT INTO building_catalog (type, name, base_cost, max_level, config_json) VALUES
('SHOP', 'Neon Shop', 2500, 10, '{"category":"retail","production":false}'),
('FACTORY', 'Cyber Factory', 5000, 10, '{"category":"industry","production":true}'),
('OFFICE', 'Data Office', 4000, 10, '{"category":"services","production":true}'),
('POWER_PLANT', 'Power Plant', 6000, 10, '{"category":"energy","production":true}');
INSERT OR IGNORE INTO resources (id, code, name, category) VALUES
('res-energy','ENERGY','Energy','utility'),('res-metal','METAL','Metal','material'),
('res-electronics','ELECTRONICS','Electronics','material'),('res-components','COMPONENTS','Components','manufactured'),('res-goods','GOODS','Goods','retail');
WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM nums WHERE n < 200)
INSERT INTO plots (id, district_id, plot_number, grid_x, grid_y, land_type, base_price, status)
SELECT 'plot-' || printf('%03d', n), 'neon-central', n, ((n - 1) % 20), ((n - 1) / 20),
CASE WHEN n % 10 = 0 THEN 'PREMIUM' WHEN n % 3 = 0 THEN 'COMMERCIAL' ELSE 'STANDARD' END,
CASE WHEN n % 10 = 0 THEN 6000 WHEN n % 3 = 0 THEN 4000 ELSE 3000 END, 'AVAILABLE' FROM nums;