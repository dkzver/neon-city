export function businessStorageCapacity(level: number): number {
  return 500 + Math.max(0, Math.floor(level) - 1) * 250;
}

export function logisticsTravelSeconds(quantity: number): number {
  return 90 + Math.ceil(Math.max(0, quantity) / 100) * 30;
}

export function logisticsFee(quantity: number): number {
  return 5 + Math.ceil(Math.max(0, quantity) / 100) * 2;
}
