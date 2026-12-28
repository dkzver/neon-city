import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import type { Env } from "./env";
import { verifyTelegramInitData } from "./telegram";
import { issueSession, verifySession } from "./session";

type Vars = { playerId: string };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();
app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin && origin !== c.env.APP_ORIGIN) return c.json({ success: false, error: { code: "ORIGIN_NOT_ALLOWED" } }, 403);
  await next();
});
app.use("/api/*", cors({ origin: (origin, c) => origin === c.env.APP_ORIGIN ? origin : "", allowHeaders: ["Content-Type", "Authorization", "Idempotency-Key"], allowMethods: ["GET", "POST", "OPTIONS"] }));
app.get("/health", c => c.json({ ok: true, service: "neon-city-api", version: "0.1.0" }));

app.post("/api/v1/auth/telegram", async c => {
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ initData: z.string().min(1) }).safeParse(body);
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_REQUEST" } }, 400);
  const telegramUser = await verifyTelegramInitData(parsed.data.initData, c.env.TELEGRAM_BOT_TOKEN);
  if (!telegramUser) return c.json({ success: false, error: { code: "INVALID_TELEGRAM_DATA" } }, 401);
  const now = Date.now();
  await c.env.DB.prepare(`INSERT INTO users (id, telegram_id, username, display_name, created_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(telegram_id) DO UPDATE SET
    username = excluded.username, display_name = excluded.display_name, last_seen_at = excluded.last_seen_at`)
    .bind(crypto.randomUUID(), telegramUser.id, telegramUser.username ?? null, telegramUser.first_name ?? "Player", now, now).run();
  const user = await c.env.DB.prepare("SELECT id, display_name FROM users WHERE telegram_id = ?").bind(telegramUser.id).first<{id:string;display_name:string}>();
  if (!user) return c.json({ success: false, error: { code: "USER_CREATE_FAILED" } }, 500);
  await c.env.DB.prepare("INSERT OR IGNORE INTO wallets (user_id, credits, neon, updated_at) VALUES (?, 10000, 100, ?)").bind(user.id, now).run();
  const wallet = await c.env.DB.prepare("SELECT credits, neon FROM wallets WHERE user_id = ?").bind(user.id).first<{credits:number;neon:number}>();
  return c.json({ success: true, data: { accessToken: await issueSession(user.id, c.env.SESSION_SECRET), player: { id: user.id, displayName: user.display_name, ...wallet } } });
});
app.use("/api/v1/*", async (c, next) => {
  if (c.req.path.startsWith("/api/v1/auth/")) return next();
  const auth = c.req.header("Authorization") ?? "";
  const playerId = await verifySession(auth.startsWith("Bearer ") ? auth.slice(7) : "", c.env.SESSION_SECRET);
  if (!playerId) return c.json({ success: false, error: { code: "UNAUTHORIZED" } }, 401);
  c.set("playerId", playerId); await next();
});
app.get("/api/v1/player/me", async c => {
  const player = await c.env.DB.prepare("SELECT u.id, u.display_name AS displayName, w.credits, w.neon FROM users u JOIN wallets w ON w.user_id = u.id WHERE u.id = ?").bind(c.get("playerId")).first();
  return c.json({ success: true, data: player });
});
app.get("/api/v1/city/map", async c => {
  const id = c.req.query("districtId") ?? "neon-central";
  const district = await c.env.DB.prepare("SELECT * FROM districts WHERE id = ?").bind(id).first();
  if (!district) return c.json({ success: false, error: { code: "DISTRICT_NOT_FOUND" } }, 404);
  const plots = await c.env.DB.prepare("SELECT id, plot_number AS plotNumber, grid_x AS x, grid_y AS y, land_type AS landType, base_price AS basePrice, status, owner_id AS ownerId FROM plots WHERE district_id = ? ORDER BY plot_number").bind(id).all();
  return c.json({ success: true, data: { district, plots: plots.results } });
});
app.get("/api/v1/plots/:id", async c => {
  const plot = await c.env.DB.prepare("SELECT * FROM plots WHERE id = ?").bind(c.req.param("id")).first();
  return plot ? c.json({ success: true, data: plot }) : c.json({ success: false, error: { code: "PLOT_NOT_FOUND" } }, 404);
});
app.post("/api/v1/plots/:id/purchase", async c => {
  const key = c.req.header("Idempotency-Key");
  if (!key || key.length < 8 || key.length > 128) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REQUIRED" } }, 400);
  const playerId = c.get("playerId"), plotId = c.req.param("id");
  const previous = await c.env.DB.prepare("SELECT action, result_json FROM idempotency_keys WHERE user_id = ? AND key = ?").bind(playerId, key).first<{action:string;result_json:string|null}>();
  if (previous) {
    if (previous.action !== "PLOT_PURCHASE") return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    if (!previous.result_json) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_IN_PROGRESS" } }, 409);
    const replay = JSON.parse(previous.result_json);
    if (replay.data?.plotId !== plotId) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ ...replay, data: { ...replay.data, balance: wallet?.credits ?? 0 } });
  }
  const plot = await c.env.DB.prepare("SELECT id, base_price, status, owner_id FROM plots WHERE id = ?").bind(plotId).first<{id:string;base_price:number;status:string;owner_id:string|null}>();
  if (!plot) return c.json({ success: false, error: { code: "PLOT_NOT_FOUND" } }, 404);
  if (plot.status !== "AVAILABLE" || plot.owner_id) return c.json({ success: false, error: { code: "PLOT_ALREADY_OWNED" } }, 409);
  const result = { success: true, data: { plotId, ownerId: playerId, price: plot.base_price } };
  try {
    // D1 batch is transactional. A unique-key collision rolls back the entire batch.
    const batch = await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO idempotency_keys (user_id, key, action, result_json, created_at) VALUES (?, ?, 'PLOT_PURCHASE', NULL, ?)")
        .bind(playerId, key, Date.now()),
      c.env.DB.prepare("UPDATE plots SET owner_id = ?, status = 'OWNED' WHERE id = ? AND status = 'AVAILABLE' AND owner_id IS NULL")
        .bind(playerId, plotId),
      c.env.DB.prepare("UPDATE idempotency_keys SET result_json = ? WHERE user_id = ? AND key = ? AND changes() = 1")
        .bind(JSON.stringify(result), playerId, key),
      c.env.DB.prepare("DELETE FROM idempotency_keys WHERE user_id = ? AND key = ? AND result_json IS NULL")
        .bind(playerId, key)
    ]);
    if ((batch[1]?.meta?.changes ?? 0) !== 1) return c.json({ success: false, error: { code: "PURCHASE_CONFLICT" } }, 409);
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ ...result, data: { ...result.data, balance: wallet?.credits ?? 0 } });
  } catch (error) {
    const existing = await c.env.DB.prepare("SELECT action, result_json FROM idempotency_keys WHERE user_id = ? AND key = ?").bind(playerId, key).first<{action:string;result_json:string|null}>();
    if (existing) {
      if (existing.action !== "PLOT_PURCHASE") return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
      if (!existing.result_json) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_IN_PROGRESS" } }, 409);
      const replay = JSON.parse(existing.result_json);
      if (replay.data?.plotId !== plotId) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
      const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
      return c.json({ ...replay, data: { ...replay.data, balance: wallet?.credits ?? 0 } });
    }
    if (error instanceof Error && error.message.includes("INSUFFICIENT_FUNDS")) return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS" } }, 409);
    if (error instanceof Error && /UNIQUE constraint failed.*idempotency_keys/.test(error.message)) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_IN_PROGRESS" } }, 409);
    throw error;
  }
});
app.get("/api/v1/catalog", async c => {
  const buildings = await c.env.DB.prepare("SELECT * FROM building_catalog ORDER BY type").all();
  const resources = await c.env.DB.prepare("SELECT * FROM resources ORDER BY code").all();
  return c.json({ success: true, data: { buildings: buildings.results, resources: resources.results } });
});
export class DistrictRoom {
  constructor(private state: DurableObjectState) {}
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket upgrade required", { status: 426 });
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    server.send(JSON.stringify({ event: "district.connected", timestamp: Date.now() }));
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) { ws.send(JSON.stringify({ event: "district.ack", received: typeof message === "string" })); }
}
export default app;
