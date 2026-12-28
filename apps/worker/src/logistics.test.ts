import { describe, expect, it } from "vitest";
import { businessStorageCapacity, depotParkingCapacity, depotUpgradeCost, logisticsFee, logisticsTravelSeconds, roadInfrastructureEffects, roadUpgradeCost } from "./logistics";

describe("enterprise logistics rules", () => {
  it("scales local storage with building level", () => {
    expect(businessStorageCapacity(1)).toBe(500);
    expect(businessStorageCapacity(2)).toBe(750);
    expect(businessStorageCapacity(10)).toBe(2750);
  });
  it("calculates freight time in 100-unit cargo bands", () => {
    expect(logisticsTravelSeconds(1)).toBe(120);
    expect(logisticsTravelSeconds(1, 2)).toBe(60);
    expect(logisticsTravelSeconds(1, 0.7)).toBe(172);
    expect(logisticsTravelSeconds(100)).toBe(120);
    expect(logisticsTravelSeconds(101)).toBe(150);
  });
  it("calculates a minimum fee and scales by cargo bands", () => {
    expect(logisticsFee(1)).toBe(7);
    expect(logisticsFee(100)).toBe(7);
    expect(logisticsFee(101)).toBe(9);
  });
});

describe("player road infrastructure", () => {
  it("only improves routes when a road lies on the freight corridor", () => {
    const result = roadInfrastructureEffects(14, 8, [
      { gridX: 10, gridY: 2, level: 1 },
      { gridX: 12, gridY: 5, level: 2 },
      { gridX: 3, gridY: 3, level: 5 }
    ]);
    expect(result.roadCount).toBe(2);
    expect(result.roadLevelSum).toBe(3);
    expect(result.speedMultiplier).toBe(1.075);
    expect(result.feeDiscount).toBe(3);
  });
  it("caps road bonuses and supports an empty network", () => {
    expect(roadInfrastructureEffects(10, 5, []).speedMultiplier).toBe(1);
    expect(roadInfrastructureEffects(10, 5, Array.from({length:30},(_,i)=>({gridX:10,gridY:i%6,level:5}))).speedMultiplier).toBe(1.5);
  });
});

describe("road upgrade pricing", () => {
  it("increases the cost by current level and stops at level five", () => {
    expect(roadUpgradeCost(1)).toBe(900);
    expect(roadUpgradeCost(2)).toBe(1800);
    expect(roadUpgradeCost(3)).toBe(2700);
    expect(roadUpgradeCost(4)).toBe(3600);
    expect(roadUpgradeCost(5)).toBe(0);
  });
});


describe("custom depot route origin", () => {
  it("uses the owned depot as the first freight corridor segment", () => {
    const result = roadInfrastructureEffects(14, 8, [
      { gridX: 6, gridY: 2, level: 2 },
      { gridX: 10, gridY: 2, level: 1 }
    ], 6, 2);
    expect(result.roadCount).toBe(2);
    expect(result.roadLevelSum).toBe(3);
  });
});

describe("depot capacity and upgrade costs", () => {
  it("adds two parking slots per depot level", async () => {
    const { depotParkingCapacity } = await import("./logistics");
    expect(depotParkingCapacity(1)).toBe(2);
    expect(depotParkingCapacity(3)).toBe(6);
    expect(depotParkingCapacity(5)).toBe(10);
  });
  it("scales depot upgrades by current level and caps at level five", async () => {
    const { depotUpgradeCost } = await import("./logistics");
    expect([1,2,3,4,5].map(depotUpgradeCost)).toEqual([2500,5000,7500,10000,0]);
  });
});
