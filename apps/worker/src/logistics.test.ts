import { describe, expect, it } from "vitest";
import { businessStorageCapacity, logisticsFee, logisticsTravelSeconds } from "./logistics";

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
