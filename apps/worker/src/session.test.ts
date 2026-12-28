import { describe, expect, it } from "vitest";
import { issueSession, verifySession } from "./session";

describe("session tokens", () => {
  it("issues and verifies a signed session", async () => {
    const token = await issueSession("player-1", "test-secret");
    await expect(verifySession(token, "test-secret")).resolves.toBe("player-1");
  });

  it("rejects a token signed with another secret", async () => {
    const token = await issueSession("player-1", "test-secret");
    await expect(verifySession(token, "wrong-secret")).resolves.toBeNull();
  });

  it("rejects malformed tokens without throwing", async () => {
    await expect(verifySession("not-a-token", "test-secret")).resolves.toBeNull();
    await expect(verifySession("abc.%%%..extra", "test-secret")).resolves.toBeNull();
    await expect(verifySession(".abc", "test-secret")).resolves.toBeNull();
  });
});
