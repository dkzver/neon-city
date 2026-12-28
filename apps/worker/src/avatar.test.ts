import { describe, expect, it } from "vitest";
import { getFacing, isValidAvatarMove } from "./avatar";

describe("avatar movement rules", () => {
  const current = { x: 10, y: 5 };

  it("allows one-cell orthogonal and diagonal movement", () => {
    expect(isValidAvatarMove(current, { x: 11, y: 5 }, 20, 10)).toBe(true);
    expect(isValidAvatarMove(current, { x: 9, y: 4 }, 20, 10)).toBe(true);
  });

  it("rejects teleporting, staying in place and leaving the district", () => {
    expect(isValidAvatarMove(current, { x: 13, y: 5 }, 20, 10)).toBe(false);
    expect(isValidAvatarMove(current, current, 20, 10)).toBe(false);
    expect(isValidAvatarMove(current, { x: 20, y: 5 }, 20, 10)).toBe(false);
    expect(isValidAvatarMove(current, { x: -1, y: 5 }, 20, 10)).toBe(false);
  });

  it("returns the facing direction", () => {
    expect(getFacing(current, { x: 11, y: 5 })).toBe("E");
    expect(getFacing(current, { x: 9, y: 4 })).toBe("NW");
    expect(getFacing(current, { x: 10, y: 6 })).toBe("S");
  });
});
