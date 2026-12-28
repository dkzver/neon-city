INSERT OR IGNORE INTO resources (id, code, name, category) VALUES
('res-energy','ENERGY','Energy','utility'),('res-metal','METAL','Metal','material'),
('res-electronics','ELECTRONICS','Electronics','material'),('res-components','COMPONENTS','Components','manufactured'),('res-goods','GOODS','Goods','retail');

-- Production recipes and a single active production line per business.
CREATE UNIQUE INDEX idx_production_one_running_job
  ON production_jobs(business_id) WHERE status = 'RUNNING';

-- Existing production-capable buildings become player businesses.
INSERT INTO businesses (id, owner_id, building_id, business_type, last_processed_at, config_json)
SELECT 'business-' || b.id, p.owner_id, b.id, b.building_type, b.created_at, '{}'
FROM buildings b
JOIN plots p ON p.id = b.plot_id
WHERE p.owner_id IS NOT NULL
  AND b.building_type IN ('FACTORY','OFFICE','SHOP','POWER_PLANT')
  AND NOT EXISTS (SELECT 1 FROM businesses existing WHERE existing.building_id = b.id);

INSERT INTO production_recipes (id, output_resource_id, output_quantity, duration_sec, config_json)
VALUES
  ('recipe-components', 'res-components', 1, 300, '{"name":"Сборка компонентов","buildingTypes":["FACTORY"]}'),
  ('recipe-electronics', 'res-electronics', 1, 600, '{"name":"Производство электроники","buildingTypes":["OFFICE"]}'),
  ('recipe-goods', 'res-goods', 2, 420, '{"name":"Комплектация товаров","buildingTypes":["SHOP"]}');

INSERT INTO recipe_inputs (recipe_id, resource_id, quantity) VALUES
  ('recipe-components', 'res-metal', 2),
  ('recipe-components', 'res-energy', 1),
  ('recipe-electronics', 'res-components', 2),
  ('recipe-electronics', 'res-energy', 2),
  ('recipe-goods', 'res-components', 1),
  ('recipe-goods', 'res-electronics', 1);
