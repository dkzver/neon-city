export function businessStorageCapacity(level: number): number {
  return 500 + Math.max(0, Math.floor(level) - 1) * 250;
}

export function logisticsTravelSeconds(quantity: number, speedMultiplier = 1): number {
  const baseSeconds = 90 + Math.ceil(Math.max(0, quantity) / 100) * 30;
  return Math.max(30, Math.ceil(baseSeconds / Math.max(0.1, speedMultiplier)));
}

export function logisticsFee(quantity: number): number {
  return 5 + Math.ceil(Math.max(0, quantity) / 100) * 2;
}

export type RoadCoordinate = { gridX: number; gridY: number; level: number };

export function roadInfrastructureEffects(destinationX: number, destinationY: number, roads: RoadCoordinate[], originX = 10, originY = 0) {
  const cells = new Set<string>();
  const addLine = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
    let x = x1, y = y1;
    cells.add(`${x},${y}`);
    while (x !== x2 || y !== y2) {
      if (x !== x2) x += dx;
      else if (y !== y2) y += dy;
      cells.add(`${x},${y}`);
    }
  };
  addLine(originX, originY, 10, 5);
  addLine(10, 5, destinationX, 5);
  addLine(destinationX, 5, destinationX, destinationY);
  const active = roads.filter(road => cells.has(`${road.gridX},${road.gridY}`));
  const roadLevelSum = active.reduce((sum, road) => sum + Math.max(1, Math.min(5, road.level)), 0);
  return {
    roadCount: active.length,
    roadLevelSum,
    speedMultiplier: 1 + Math.min(0.5, roadLevelSum * 0.025),
    feeDiscount: Math.min(5, roadLevelSum)
  };
}

export function roadUpgradeCost(currentLevel: number): number {
  const level = Math.max(1, Math.min(5, Math.floor(currentLevel)));
  return level >= 5 ? 0 : 900 * level;
}

export function depotUpgradeCost(currentLevel: number): number {
  const level = Math.max(1, Math.min(5, Math.floor(currentLevel)));
  return level >= 5 ? 0 : 2500 * level;
}

export function depotParkingCapacity(level: number): number {
  return 2 * Math.max(1, Math.min(5, Math.floor(level)));
}


export function vehicleWear(quantity: number, cargoCapacity: number): number {
  const loadRatio = Math.min(1, Math.max(0, quantity) / Math.max(1, cargoCapacity));
  return 4 + Math.ceil(loadRatio * 6);
}

export function vehicleConditionSpeedFactor(condition: number): number {
  const value = Math.max(0, Math.min(100, Math.floor(condition)));
  return value >= 70 ? 1 : value >= 40 ? 0.85 : value > 0 ? 0.65 : 0;
}

export function vehicleRepairCost(condition: number): number {
  const value = Math.max(0, Math.min(100, Math.floor(condition)));
  return (100 - value) * 20;
}


export function vehicleFuelCapacity(code: string): number {
  return code === "TRUCK" ? 500 : code === "VAN" ? 200 : 100;
}

export function vehicleFuelPerTrip(code: string): number {
  return code === "TRUCK" ? 25 : code === "VAN" ? 10 : 5;
}

export function vehicleRefuelCost(fuelType: string, amount: number): number {
  return Math.max(0, Math.floor(amount)) * (fuelType === "ENERGY" ? 10 : 12);
}


export function serviceStationBuildCost(): number { return 8000; }
export function serviceStationUnitPrice(fuelType: string): number { return fuelType === "ENERGY" ? 6 : fuelType === "FUEL" ? 8 : 0; }
export function serviceStationOwnerPayout(totalPrice: number): number { return Math.floor(totalPrice * 0.8); }
export function serviceStationRestockCost(fuelType: string, amount: number): number { return fuelType === "FUEL" ? amount * 4 : 0; }

 
export function repairWorkshopBuildCost(): number { return 12000; }
export function repairWorkshopComponentCapacity(): number { return 200; }
export function repairWorkshopRestockLimit(): number { return 50; }
export function repairWorkshopComponentsRequired(restoredCondition: number): number {
  return Math.ceil(Math.max(0, Math.min(100, Math.floor(restoredCondition))) / 10);
}
export function repairWorkshopUnitPrice(): number { return 18; }
export function repairWorkshopOwnerPayout(totalPrice: number): number { return Math.floor(Math.max(0, totalPrice) * 0.8); }
