import { describe, it, expect } from "vitest";
import { verifyTelegramInitData } from "./telegram";
describe("Telegram initData verification", () => {
  it("rejects missing hash", async () => expect(verifyTelegramInitData("user=%7B%22id%22%3A1%7D", "token")).resolves.toBeNull());
  it("rejects malformed user JSON", async () => expect(verifyTelegramInitData("hash=abc&auth_date=1&user=nope", "token")).resolves.toBeNull());
});