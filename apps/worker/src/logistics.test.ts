import { describe, expect, it } from "vitest";
import { businessStorageCapacity, depotParkingCapacity, depotUpgradeCost, logisticsFee, logisticsTravelSeconds, roadInfrastructureEffects, roadUpgradeCost, vehicleConditionSpeedFactor, vehicleRepairCost, vehicleWear, vehicleFuelCapacity, vehicleFuelPerTrip, vehicleRefuelCost, serviceStationBuildCost, serviceStationUnitPrice, serviceStationOwnerPayout, serviceStationRestockCost, repairWorkshopBuildCost, repairWorkshopComponentCapacity, repairWorkshopRestockLimit, repairWorkshopComponentsRequired, repairWorkshopUnitPrice, repairWorkshopOwnerPayout } from "./logistics";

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
  it("adds two parking slots per depot level", () => {
    expect(depotParkingCapacity(1)).toBe(2);
    expect(depotParkingCapacity(3)).toBe(6);
    expect(depotParkingCapacity(5)).toBe(10);
  });
  it("scales depot upgrades by current level and caps at level five", () => {
    expect([1,2,3,4,5].map(depotUpgradeCost)).toEqual([2500,5000,7500,10000,0]);
  });
});


describe("vehicle condition and maintenance", () => {
  it("adds wear based on the share of cargo capacity used", () => {
    expect(vehicleWear(1, 100)).toBe(5);
    expect(vehicleWear(50, 100)).toBe(7);
    expect(vehicleWear(100, 100)).toBe(10);
  });
  it("reduces travel speed in condition bands", () => {
    expect(vehicleConditionSpeedFactor(100)).toBe(1);
    expect(vehicleConditionSpeedFactor(70)).toBe(1);
    expect(vehicleConditionSpeedFactor(69)).toBe(0.85);
    expect(vehicleConditionSpeedFactor(40)).toBe(0.85);
    expect(vehicleConditionSpeedFactor(39)).toBe(0.65);
    expect(vehicleConditionSpeedFactor(0)).toBe(0);
  });
  it("charges 20 Credits per missing condition point", () => {
    expect(vehicleRepairCost(100)).toBe(0);
    expect(vehicleRepairCost(75)).toBe(500);
    expect(vehicleRepairCost(0)).toBe(2000);
  });
});


describe("vehicle fuel and charging", () => {
  it("defines capacity and per-shipment consumption by vehicle type", () => {
    expect(vehicleFuelCapacity("DRONE")).toBe(100);
    expect(vehicleFuelCapacity("VAN")).toBe(200);
    expect(vehicleFuelCapacity("TRUCK")).toBe(500);
    expect(vehicleFuelPerTrip("DRONE")).toBe(5);
    expect(vehicleFuelPerTrip("VAN")).toBe(10);
    expect(vehicleFuelPerTrip("TRUCK")).toBe(25);
  });
  it("prices premium system-terminal refuelling for both energy and fuel", () => {
    expect(vehicleRefuelCost("FUEL", 25)).toBe(300);
    expect(vehicleRefuelCost("ENERGY", 25)).toBe(250);
  });
});


describe("public service station economy", () => {
  it("uses the configured construction and service prices", () => {
    expect(serviceStationBuildCost()).toBe(8000);
    expect(serviceStationUnitPrice("ENERGY")).toBe(6);
    expect(serviceStationUnitPrice("FUEL")).toBe(8);
    expect(serviceStationUnitPrice("UNKNOWN")).toBe(0);
  });
  it("pays station owners 80 percent and prices fuel restocking", () => {
    expect(serviceStationOwnerPayout(6)).toBe(4);
    expect(serviceStationOwnerPayout(8)).toBe(6);
    expect(serviceStationRestockCost("ENERGY", 100)).toBe(0);
    expect(serviceStationRestockCost("FUEL", 100)).toBe(400);
    expect(serviceStationUnitPrice("ENERGY")).toBeLessThan(10);
    expect(serviceStationUnitPrice("FUEL")).toBeLessThan(12);
  });
});

 
describe("public repair workshop economy", () => {
  it("defines construction, stock and restock limits", () => {
    expect(repairWorkshopBuildCost()).toBe(12000);
    expect(repairWorkshopComponentCapacity()).toBe(200);
    expect(repairWorkshopRestockLimit()).toBe(50);
  });
  it("uses one component per ten restored condition points", () => {
    expect(repairWorkshopComponentsRequired(1)).toBe(1);
    expect(repairWorkshopComponentsRequired(10)).toBe(1);
    expect(repairWorkshopComponentsRequired(11)).toBe(2);
    expect(repairWorkshopComponentsRequired(100)).toBe(10);
    expect(repairWorkshopComponentsRequired(0)).toBe(0);
  });
  it("prices repairs below the system terminal and pays owners 80 percent", () => {
    expect(repairWorkshopUnitPrice()).toBe(18);
    expect(repairWorkshopOwnerPayout(1800)).toBe(1440);
    expect(repairWorkshopUnitPrice()).toBeLessThan(20);
  });
});
