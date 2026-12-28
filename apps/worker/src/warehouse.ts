export const WAREHOUSE_BASE_CAPACITY = 1000;
export const WAREHOUSE_CAPACITY_PER_LEVEL = 500;
export const WAREHOUSE_MAX_LEVEL = 10;
export const WAREHOUSE_UPGRADE_BASE_COST = 3000;

export function warehouseCapacity(level: number): number {
  const safeLevel = Math.min(WAREHOUSE_MAX_LEVEL, Math.max(1, Math.floor(level) || 1));
  return WAREHOUSE_BASE_CAPACITY + (safeLevel - 1) * WAREHOUSE_CAPACITY_PER_LEVEL;
}

export function warehouseUpgradeCost(level: number): number {
  return WAREHOUSE_UPGRADE_BASE_COST * Math.min(WAREHOUSE_MAX_LEVEL, Math.max(1, Math.floor(level) || 1));
}

export function hasWarehouseSpace(used: number, incoming: number, level: number): boolean {
  return Number.isFinite(used) && Number.isFinite(incoming)
    && used >= 0 && incoming >= 0 && used + incoming <= warehouseCapacity(level);
}
