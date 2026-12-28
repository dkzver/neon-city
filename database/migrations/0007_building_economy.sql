ALTER TABLE building_catalog
  ADD COLUMN economy_json TEXT NOT NULL DEFAULT '{}';

ALTER TABLE buildings
  ADD COLUMN last_economy_at INTEGER NOT NULL DEFAULT 0;

UPDATE building_catalog SET economy_json = '{"incomePerHour":110,"upkeepPerHour":20,"resourceCode":null,"resourcePerHour":0}' WHERE type = 'SHOP';
UPDATE building_catalog SET economy_json = '{"incomePerHour":180,"upkeepPerHour":55,"resourceCode":"METAL","resourcePerHour":2}' WHERE type = 'FACTORY';
UPDATE building_catalog SET economy_json = '{"incomePerHour":150,"upkeepPerHour":35,"resourceCode":"ELECTRONICS","resourcePerHour":1}' WHERE type = 'OFFICE';
UPDATE building_catalog SET economy_json = '{"incomePerHour":130,"upkeepPerHour":50,"resourceCode":"ENERGY","resourcePerHour":3}' WHERE type = 'POWER_PLANT';
