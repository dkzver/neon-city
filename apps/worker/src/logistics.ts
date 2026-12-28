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
