import { describe, expect, it } from "vitest";
import {
  WAREHOUSE_MAX_LEVEL,
  hasWarehouseSpace,
  warehouseCapacity,
  warehouseUpgradeCost
} from "./warehouse";

describe("player warehouse progression", () => {
  it("starts with 1,000 units and adds 500 per level", () => {
    expect(warehouseCapacity(1)).toBe(1000);
    expect(warehouseCapacity(2)).toBe(1500);
    expect(warehouseCapacity(WAREHOUSE_MAX_LEVEL)).toBe(5500);
  });

  it("prices upgrades by current level", () => {
    expect(warehouseUpgradeCost(1)).toBe(3000);
    expect(warehouseUpgradeCost(2)).toBe(6000);
    expect(warehouseUpgradeCost(10)).toBe(30000);
  });

  it("allows an exact fit and rejects overflow", () => {
    expect(hasWarehouseSpace(990, 10, 1)).toBe(true);
    expect(hasWarehouseSpace(990, 11, 1)).toBe(false);
    expect(hasWarehouseSpace(1500, 1, 2)).toBe(false);
  });

  it("rejects invalid quantities", () => {
    expect(hasWarehouseSpace(-1, 1, 1)).toBe(false);
    expect(hasWarehouseSpace(10, Number.NaN, 1)).toBe(false);
  });
});
