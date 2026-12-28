import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import type { Env } from "./env";
import { verifyTelegramInitData } from "./telegram";
import { issueSession, verifySession } from "./session";
import { getFacing, isValidAvatarMove } from "./avatar";
import { WAREHOUSE_BASE_CAPACITY, WAREHOUSE_CAPACITY_PER_LEVEL, WAREHOUSE_MAX_LEVEL, warehouseCapacity, warehouseUpgradeCost } from "./warehouse";
import { businessStorageCapacity, depotParkingCapacity, depotUpgradeCost, logisticsFee, logisticsTravelSeconds, roadInfrastructureEffects, roadUpgradeCost, vehicleConditionSpeedFactor, vehicleRepairCost, vehicleWear, vehicleRefuelCost, serviceStationBuildCost, serviceStationUnitPrice, serviceStationOwnerPayout, serviceStationRestockCost, repairWorkshopBuildCost, repairWorkshopComponentCapacity, repairWorkshopRestockLimit, repairWorkshopComponentsRequired, repairWorkshopUnitPrice, repairWorkshopOwnerPayout } from "./logistics";

type Vars = { playerId: string };

const STARTER_ACHIEVEMENTS = [
  { code: "first_steps", reward: 100, condition: "movement" },
  { code: "land_owner", reward: 250, condition: "land" },
  { code: "first_build", reward: 500, condition: "building" }
] as const;

const DAILY_MISSIONS = [
  { code: "walk_5", title: "Патруль улиц", description: "Сделайте 5 шагов по городу.", activity: "steps", target: 5, reward: 50 },
  { code: "buy_land", title: "Новый актив", description: "Приобретите участок сегодня.", activity: "landPurchases", target: 1, reward: 100 },
  { code: "build_today", title: "Городской созидатель", description: "Постройте здание сегодня.", activity: "buildings", target: 1, reward: 150 }
] as const;

const CITY_EVENTS = [
  { code: "event_steppe_patrol", title: "Огни степи", description: "Вместе пройдите 80 клеток и осветите периметр Степных Окраин.", districtId: "steppe", districtName: "Степные Окраины", activity: "steps", target: 8, reward: 120 },
  { code: "event_forge_pulse", title: "Пульс кузницы", description: "Вместе постройте 10 зданий и запустите производственный квартал.", districtId: "forge", districtName: "Кузница", activity: "buildings", target: 1, reward: 180 },
  { code: "event_trade_fair", title: "Ярмарка Нео-Улуса", description: "Вместе приобретите 10 участков и откройте новые точки торговли.", districtId: "trade", districtName: "Торговый тракт", activity: "landPurchases", target: 1, reward: 140 }
] as const;

function getCityEvent(now: number) {
  const dayNumber = Math.floor(now / 86_400_000);
  return CITY_EVENTS[dayNumber % CITY_EVENTS.length];
}

const CITY_EVENT_REWARD = 75;
const CITY_EVENT_MIN_CONTRIBUTION = 1;

async function ensureCityEvent(db: D1Database, now: number) {
  const event = getCityEvent(now);
  const date = new Date(now).toISOString().slice(0, 10);
  await db.prepare(`INSERT OR IGNORE INTO city_event_daily
    (event_date, event_code, progress, target, reward_per_player, updated_at)
    VALUES (?, ?, 0, ?, ?, ?)`)
    .bind(date, event.code, event.target * 10, CITY_EVENT_REWARD, now).run();
  return { event, date };
}

async function recordCityEventActivity(db: D1Database, userId: string, activity: "steps" | "land_purchases" | "buildings", now: number) {
  const { event, date } = await ensureCityEvent(db, now);
  const matches = event.activity === (activity === "land_purchases" ? "landPurchases" : activity);
  if (!matches) return;
  await db.batch([
    db.prepare(`UPDATE city_event_daily SET progress = MIN(target, progress + 1), updated_at = ?
      WHERE event_date = ? AND event_code = ?`).bind(now, date, event.code),
    db.prepare(`INSERT INTO city_event_contributions (event_date, user_id, contribution, updated_at)
      VALUES (?, ?, 1, ?) ON CONFLICT(event_date, user_id)
      DO UPDATE SET contribution = contribution + 1, updated_at = excluded.updated_at`).bind(date, userId, now),
    db.prepare(`INSERT OR IGNORE INTO city_event_announcements
      (event_date, milestone_pct, event_code, progress, target, created_at)
      SELECT event_date, 25, event_code, progress, target, ?
      FROM city_event_daily
      WHERE event_date = ? AND event_code = ?
        AND progress >= CAST((target * 25 + 99) / 100 AS INTEGER)`).bind(now, date, event.code),
    db.prepare(`INSERT OR IGNORE INTO city_event_announcements
      (event_date, milestone_pct, event_code, progress, target, created_at)
      SELECT event_date, 50, event_code, progress, target, ?
      FROM city_event_daily
      WHERE event_date = ? AND event_code = ?
        AND progress >= CAST((target * 50 + 99) / 100 AS INTEGER)`).bind(now, date, event.code),
    db.prepare(`INSERT OR IGNORE INTO city_event_announcements
      (event_date, milestone_pct, event_code, progress, target, created_at)
      SELECT event_date, 75, event_code, progress, target, ?
      FROM city_event_daily
      WHERE event_date = ? AND event_code = ?
        AND progress >= CAST((target * 75 + 99) / 100 AS INTEGER)`).bind(now, date, event.code),
    db.prepare(`INSERT OR IGNORE INTO city_event_announcements
      (event_date, milestone_pct, event_code, progress, target, created_at)
      SELECT event_date, 100, event_code, progress, target, ?
      FROM city_event_daily
      WHERE event_date = ? AND event_code = ?
        AND progress >= CAST((target * 100 + 99) / 100 AS INTEGER)`).bind(now, date, event.code)
  ]);
}

async function incrementDailyActivity(db: D1Database, userId: string, field: "steps" | "land_purchases" | "buildings", now: number) {
  const date = new Date(now).toISOString().slice(0, 10);
  const column = field;
  await db.prepare(`INSERT INTO player_daily_activity (user_id, activity_date, ${column}, updated_at)
    VALUES (?, ?, 1, ?) ON CONFLICT(user_id, activity_date)
    DO UPDATE SET ${column} = ${column} + 1, updated_at = excluded.updated_at`)
    .bind(userId, date, now).run();
}

async function awardEligibleAchievements(db: D1Database, userId: string) {
  const [avatar, land, building] = await Promise.all([
    db.prepare("SELECT 1 AS ok FROM player_avatars WHERE user_id = ? AND (grid_x != 10 OR grid_y != 5) LIMIT 1").bind(userId).first(),
    db.prepare("SELECT 1 AS ok FROM plots WHERE owner_id = ? LIMIT 1").bind(userId).first(),
    db.prepare("SELECT 1 AS ok FROM buildings b JOIN plots p ON p.id = b.plot_id WHERE p.owner_id = ? LIMIT 1").bind(userId).first()
  ]);
  const eligible = new Set<string>();
  if (avatar) eligible.add("movement");
  if (land) eligible.add("land");
  if (building) eligible.add("building");
  const now = Date.now();
  const statements = STARTER_ACHIEVEMENTS.filter(item => eligible.has(item.condition)).flatMap(item => [
    db.prepare("INSERT OR IGNORE INTO player_achievements (id, user_id, achievement_code, reward_credits, unlocked_at) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), userId, item.code, item.reward, now),
    db.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1")
      .bind(item.reward, now, userId),
    db.prepare("INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at) SELECT ?, ?, 'CREDITS', ?, 'ACHIEVEMENT_REWARD', ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), userId, item.reward, item.code, now)
  ]);
  const results = statements.length ? await db.batch(statements) : [];
  const awarded = STARTER_ACHIEVEMENTS.filter((item, index) => {
    const resultIndex = STARTER_ACHIEVEMENTS.filter(candidate => eligible.has(candidate.condition)).findIndex(candidate => candidate.code === item.code) * 3;
    return eligible.has(item.condition) && (results[resultIndex]?.meta?.changes ?? 0) === 1;
  }).map(item => ({ code: item.code, reward: item.reward }));
  return awarded;
}

const app = new Hono<{ Bindings: Env; Variables: Vars }>();
app.use("/api/*", async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin && origin !== c.env.APP_ORIGIN) return c.json({ success: false, error: { code: "ORIGIN_NOT_ALLOWED" } }, 403);
  await next();
});
app.use("/api/*", cors({ origin: (origin, c) => origin === c.env.APP_ORIGIN ? origin : "", allowHeaders: ["Content-Type", "Authorization", "Idempotency-Key"], allowMethods: ["GET", "POST", "OPTIONS"] }));
app.get("/health", c => c.json({ ok: true, service: "neon-city-api", version: "0.2.0" }));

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
  await c.env.DB.prepare(`INSERT OR IGNORE INTO player_avatars
    (user_id, district_id, grid_x, grid_y, facing, appearance_json, updated_at)
    VALUES (?, 'neon-central', 10, 5, 'S', '{}', ?)`).bind(user.id, now).run();
  const wallet = await c.env.DB.prepare("SELECT credits, neon FROM wallets WHERE user_id = ?").bind(user.id).first<{credits:number;neon:number}>();
  return c.json({ success: true, data: { accessToken: await issueSession(user.id, c.env.SESSION_SECRET), player: { id: user.id, displayName: user.display_name, ...wallet } } });
});

app.use("/api/v1/*", async (c, next) => {
  if (c.req.path.startsWith("/api/v1/auth/") || c.req.path.startsWith("/api/v1/realtime/")) return next();
  const auth = c.req.header("Authorization") ?? "";
  const playerId = await verifySession(auth.startsWith("Bearer ") ? auth.slice(7) : "", c.env.SESSION_SECRET);
  if (!playerId) return c.json({ success: false, error: { code: "UNAUTHORIZED" } }, 401);
  c.set("playerId", playerId); await next();
});

app.get("/api/v1/player/me", async c => {
  const playerId = c.get("playerId");
  const now = Date.now();
  await c.env.DB.prepare(`INSERT OR IGNORE INTO player_avatars
    (user_id, district_id, grid_x, grid_y, facing, appearance_json, updated_at)
    VALUES (?, 'neon-central', 10, 5, 'S', '{}', ?)`).bind(playerId, now).run();
  const player = await c.env.DB.prepare(`SELECT u.id, u.display_name AS displayName, w.credits, w.neon,
    a.district_id AS districtId, a.grid_x AS gridX, a.grid_y AS gridY, a.facing,
    a.appearance_json AS appearanceJson
    FROM users u JOIN wallets w ON w.user_id = u.id
    JOIN player_avatars a ON a.user_id = u.id WHERE u.id = ?`).bind(playerId).first();
  return c.json({ success: true, data: player ? {
    id: player.id, displayName: player.displayName, credits: player.credits, neon: player.neon,
    avatar: {
      playerId: player.id, displayName: player.displayName, districtId: player.districtId,
      gridX: player.gridX, gridY: player.gridY, facing: player.facing,
      appearance: JSON.parse(String(player.appearanceJson ?? "{}"))
    }
  } : null });
});

app.get("/api/v1/player/achievements", async c => {
  const playerId = c.get("playerId");
  const [achievements, wallet] = await Promise.all([
    c.env.DB.prepare("SELECT achievement_code AS code, reward_credits AS reward, unlocked_at AS unlockedAt FROM player_achievements WHERE user_id = ? ORDER BY unlocked_at").bind(playerId).all(),
    c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>()
  ]);
  return c.json({ success: true, data: { achievements: achievements.results, balance: wallet?.credits ?? 0 } });
});

app.get("/api/v1/player/quests", async c => {
  const playerId = c.get("playerId");
  const [avatar, land, buildings, history] = await Promise.all([
    c.env.DB.prepare("SELECT grid_x AS x, grid_y AS y FROM player_avatars WHERE user_id = ?").bind(playerId).first<{x:number;y:number}>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM plots WHERE owner_id = ?").bind(playerId).first<{count:number}>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM buildings b JOIN plots p ON p.id = b.plot_id WHERE p.owner_id = ?").bind(playerId).first<{count:number}>(),
    c.env.DB.prepare("SELECT achievement_code AS code, unlocked_at AS completedAt FROM player_achievements WHERE user_id = ?").bind(playerId).all<{code:string;completedAt:number}>()
  ]);
  const completedAt = new Map((history.results ?? []).map(item => [item.code, item.completedAt]));
  const quests = [
    { id: "first_steps", title: "Осмотреть Нео-Улус", description: "Отойдите от точки появления и исследуйте улицы.", progress: avatar && (avatar.x !== 10 || avatar.y !== 5) || completedAt.has("first_steps") ? 1 : 0, target: 1, reward: 100 },
    { id: "land_owner", title: "Свой первый участок", description: "Приобретите свободную землю в городе.", progress: land?.count ? 1 : 0, target: 1, reward: 250 },
    { id: "first_build", title: "Основание бизнеса", description: "Постройте первое здание на своей земле.", progress: buildings?.count ? 1 : 0, target: 1, reward: 500 }
  ].map(quest => ({ ...quest, completed: quest.progress >= quest.target, completedAt: completedAt.get(quest.id) ?? null }));
  return c.json({ success: true, data: { quests } });
});

app.get("/api/v1/player/daily-missions", async c => {
  const playerId = c.get("playerId");
  const now = Date.now();
  const date = new Date(now).toISOString().slice(0, 10);
  const [activity, claims] = await Promise.all([
    c.env.DB.prepare("SELECT steps, land_purchases AS landPurchases, buildings FROM player_daily_activity WHERE user_id = ? AND activity_date = ?").bind(playerId, date).first<{steps:number;landPurchases:number;buildings:number}>(),
    c.env.DB.prepare("SELECT mission_code AS code, reward_credits AS reward, claimed_at AS claimedAt FROM player_daily_mission_claims WHERE user_id = ? AND mission_date = ?").bind(playerId, date).all<{code:string;reward:number;claimedAt:number}>()
  ]);
  const claimed = new Map((claims.results ?? []).map(item => [item.code, item]));
  const missions = DAILY_MISSIONS.map(mission => {
    const progress = Number(activity?.[mission.activity] ?? 0);
    const claim = claimed.get(mission.code);
    return { ...mission, progress: Math.min(progress, mission.target), completed: progress >= mission.target,
      claimed: Boolean(claim), claimedAt: claim?.claimedAt ?? null };
  });
  const nextResetAt = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
  return c.json({ success: true, data: { date, nextResetAt, missions } });
});

app.get("/api/v1/city/events", async c => {
  const playerId = c.get("playerId");
  const now = Date.now();
  const { event, date } = await ensureCityEvent(c.env.DB, now);
  const [global, contribution, claim, participants, announcements] = await Promise.all([
    c.env.DB.prepare("SELECT progress, target, reward_per_player AS reward FROM city_event_daily WHERE event_date = ? AND event_code = ?")
      .bind(date, event.code).first<{progress:number;target:number;reward:number}>(),
    c.env.DB.prepare("SELECT contribution FROM city_event_contributions WHERE event_date = ? AND user_id = ?")
      .bind(date, playerId).first<{contribution:number}>(),
    c.env.DB.prepare("SELECT claimed_at AS claimedAt FROM city_event_claims WHERE event_date = ? AND user_id = ?")
      .bind(date, playerId).first<{claimedAt:number}>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM city_event_contributions WHERE event_date = ? AND contribution > 0")
      .bind(date).first<{count:number}>(),
    c.env.DB.prepare("SELECT milestone_pct AS milestone, progress, target, created_at AS createdAt FROM city_event_announcements WHERE event_date = ? ORDER BY milestone_pct")
      .bind(date).all<{milestone:number;progress:number;target:number;createdAt:number}>()
  ]);
  const nextResetAt = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
  return c.json({ success: true, data: { ...event, date, progress: global?.progress ?? 0, target: global?.target ?? event.target * 10,
    completed: (global?.progress ?? 0) >= (global?.target ?? event.target * 10),
    reward: global?.reward ?? CITY_EVENT_REWARD, personalContribution: contribution?.contribution ?? 0,
    minContribution: CITY_EVENT_MIN_CONTRIBUTION, participants: participants?.count ?? 0,
    claimed: Boolean(claim), claimedAt: claim?.claimedAt ?? null, nextResetAt,
    announcements: announcements.results ?? [] } });
});

app.get("/api/v1/city/events/history", async c => {
  const history = await c.env.DB.prepare(`SELECT d.event_date AS date, d.event_code AS code,
    d.progress, d.target, d.reward_per_player AS reward, d.updated_at AS updatedAt,
    (SELECT COUNT(*) FROM city_event_contributions c
      WHERE c.event_date = d.event_date AND c.contribution > 0) AS participants,
    CASE WHEN d.progress >= d.target THEN 1 ELSE 0 END AS completed
    FROM city_event_daily d ORDER BY d.event_date DESC LIMIT 14`).all();
  return c.json({ success: true, data: { events: history.results ?? [] } });
});

app.post("/api/v1/player/daily-missions/:code/claim", async c => {
  const playerId = c.get("playerId");
  const code = c.req.param("code");
  const now = Date.now();
  const mission = DAILY_MISSIONS.find(item => item.code === code);
  if (!mission) return c.json({ success: false, error: { code: "DAILY_MISSION_NOT_FOUND" } }, 404);
  const date = new Date(now).toISOString().slice(0, 10);
  const activity = await c.env.DB.prepare("SELECT steps, land_purchases AS landPurchases, buildings FROM player_daily_activity WHERE user_id = ? AND activity_date = ?").bind(playerId, date).first<{steps:number;landPurchases:number;buildings:number}>();
  if (Number(activity?.[mission.activity] ?? 0) < mission.target) {
    return c.json({ success: false, error: { code: "DAILY_MISSION_NOT_COMPLETED" } }, 409);
  }
  const claimId = crypto.randomUUID();
  const batch = await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO player_daily_mission_claims (id, user_id, mission_date, mission_code, reward_credits, claimed_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(claimId, playerId, date, mission.code, mission.reward, now),
    c.env.DB.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1")
      .bind(mission.reward, now, playerId),
    c.env.DB.prepare("INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at) SELECT ?, ?, 'CREDITS', ?, 'DAILY_MISSION_REWARD', ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), playerId, mission.reward, claimId, now)
  ]);
  const claimedNow = (batch[0]?.meta?.changes ?? 0) === 1;
  const [wallet, claim] = await Promise.all([
    c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>(),
    c.env.DB.prepare("SELECT claimed_at AS claimedAt FROM player_daily_mission_claims WHERE user_id = ? AND mission_date = ? AND mission_code = ?").bind(playerId, date, mission.code).first<{claimedAt:number}>()
  ]);
  return c.json({ success: true, data: { code: mission.code, reward: mission.reward, balance: wallet?.credits ?? 0,
    claimed: true, alreadyClaimed: !claimedNow, claimedAt: claim?.claimedAt ?? now } });
});

app.post("/api/v1/city/events/claim", async c => {
  const playerId = c.get("playerId");
  const now = Date.now();
  const { event, date } = await ensureCityEvent(c.env.DB, now);
  const [global, contribution, existing] = await Promise.all([
    c.env.DB.prepare("SELECT progress, target, reward_per_player AS reward FROM city_event_daily WHERE event_date = ? AND event_code = ?")
      .bind(date, event.code).first<{progress:number;target:number;reward:number}>(),
    c.env.DB.prepare("SELECT contribution FROM city_event_contributions WHERE event_date = ? AND user_id = ?")
      .bind(date, playerId).first<{contribution:number}>(),
    c.env.DB.prepare("SELECT claimed_at FROM city_event_claims WHERE event_date = ? AND user_id = ?")
      .bind(date, playerId).first<{claimed_at:number}>()
  ]);
  if ((global?.progress ?? 0) < (global?.target ?? event.target * 10)) {
    return c.json({ success: false, error: { code: "CITY_EVENT_NOT_COMPLETED" } }, 409);
  }
  if ((contribution?.contribution ?? 0) < CITY_EVENT_MIN_CONTRIBUTION) {
    return c.json({ success: false, error: { code: "CITY_EVENT_NO_CONTRIBUTION" } }, 403);
  }
  if (existing) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ success: true, data: { reward: global?.reward ?? CITY_EVENT_REWARD, balance: wallet?.credits ?? 0, alreadyClaimed: true, claimedAt: existing.claimed_at } });
  }
  const reward = global?.reward ?? CITY_EVENT_REWARD;
  const batch = await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO city_event_claims (event_date, user_id, reward_credits, claimed_at) VALUES (?, ?, ?, ?)")
      .bind(date, playerId, reward, now),
    c.env.DB.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1")
      .bind(reward, now, playerId),
    c.env.DB.prepare("INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at) SELECT ?, ?, 'CREDITS', ?, 'CITY_EVENT_REWARD', ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), playerId, reward, event.code + ":" + date, now)
  ]);
  const claimedNow = (batch[0]?.meta?.changes ?? 0) === 1;
  const [wallet, claim] = await Promise.all([
    c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>(),
    c.env.DB.prepare("SELECT claimed_at AS claimedAt FROM city_event_claims WHERE event_date = ? AND user_id = ?").bind(date, playerId).first<{claimedAt:number}>()
  ]);
  return c.json({ success: true, data: { reward, balance: wallet?.credits ?? 0, alreadyClaimed: !claimedNow, claimedAt: claim?.claimedAt ?? now } });
});

app.get("/api/v1/city/map", async c => {
  const id = c.req.query("districtId") ?? "neon-central";
  const district = await c.env.DB.prepare("SELECT * FROM districts WHERE id = ?").bind(id).first();
  if (!district) return c.json({ success: false, error: { code: "DISTRICT_NOT_FOUND" } }, 404);
  const plots = await c.env.DB.prepare(`SELECT p.id, p.plot_number AS plotNumber, p.grid_x AS x, p.grid_y AS y,
    p.land_type AS landType, p.base_price AS basePrice, p.status, p.owner_id AS ownerId,
    b.building_type AS buildingType, bc.name AS buildingName, b.level AS buildingLevel
    FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id
    LEFT JOIN building_catalog bc ON bc.type = b.building_type
    WHERE p.district_id = ? ORDER BY p.plot_number`).bind(id).all();
  const avatars = await c.env.DB.prepare(`SELECT a.user_id AS playerId, u.display_name AS displayName,
    a.grid_x AS gridX, a.grid_y AS gridY, a.facing, a.appearance_json AS appearanceJson
    FROM player_avatars a JOIN users u ON u.id = a.user_id
    WHERE a.district_id = ? ORDER BY u.display_name LIMIT 200`).bind(id).all();
  return c.json({ success: true, data: { district, plots: plots.results, avatars: avatars.results.map((row: any) => ({
    playerId: row.playerId, displayName: row.displayName, gridX: row.gridX, gridY: row.gridY,
    facing: row.facing, appearance: JSON.parse(String(row.appearanceJson ?? "{}"))
  })) } });
});

app.post("/api/v1/realtime/ticket", async c => {
  return c.json({ success: true, data: { ticket: await issueSession(c.get("playerId"), c.env.SESSION_SECRET, 60), expiresIn: 60 } });
});

app.get("/api/v1/realtime/:districtId", async c => {
  const playerId = await verifySession(c.req.query("ticket") ?? "", c.env.SESSION_SECRET);
  if (!playerId) return c.json({ success: false, error: { code: "REALTIME_TICKET_INVALID" } }, 401);
  const districtId = c.req.param("districtId");
  const membership = await c.env.DB.prepare("SELECT 1 AS ok FROM player_avatars WHERE user_id = ? AND district_id = ?").bind(playerId, districtId).first();
  if (!membership) return c.json({ success: false, error: { code: "DISTRICT_ACCESS_DENIED" } }, 403);
  const id = c.env.DISTRICT_ROOM.idFromName(districtId);
  const room = c.env.DISTRICT_ROOM.get(id);
  return room.fetch(new Request("https://district-room/connect", {
    headers: { Upgrade: "websocket", "X-Player-Id": playerId }
  }));
});

app.post("/api/v1/player/avatar/move", async c => {
  const parsed = z.object({ x: z.number().int(), y: z.number().int() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_POSITION" } }, 400);
  const playerId = c.get("playerId");
  const current = await c.env.DB.prepare(`SELECT a.grid_x AS x, a.grid_y AS y, a.district_id AS districtId,
    d.width, d.height FROM player_avatars a JOIN districts d ON d.id = a.district_id
    WHERE a.user_id = ?`).bind(playerId).first<{x:number;y:number;districtId:string;width:number;height:number}>();
  if (!current) return c.json({ success: false, error: { code: "AVATAR_NOT_FOUND" } }, 404);
  const next = parsed.data;
  if (!isValidAvatarMove(current, next, current.width, current.height)) {
    return c.json({ success: false, error: { code: "INVALID_MOVE" } }, 409);
  }
  const now = Date.now();
  const updated = await c.env.DB.prepare(`UPDATE player_avatars SET grid_x = ?, grid_y = ?, facing = ?, updated_at = ?
    WHERE user_id = ? AND grid_x = ? AND grid_y = ?`)
    .bind(next.x, next.y, getFacing(current, next), now, playerId, current.x, current.y).run();
  if ((updated.meta?.changes ?? 0) !== 1) return c.json({ success: false, error: { code: "MOVE_CONFLICT" } }, 409);
  await c.env.DB.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").bind(now, playerId).run();
  await incrementDailyActivity(c.env.DB, playerId, "steps", now);
  await recordCityEventActivity(c.env.DB, playerId, "steps", now);
  await awardEligibleAchievements(c.env.DB, playerId);
  const avatar = await c.env.DB.prepare(`SELECT a.user_id AS playerId, u.display_name AS displayName,
    a.grid_x AS gridX, a.grid_y AS gridY, a.facing, a.appearance_json AS appearanceJson
    FROM player_avatars a JOIN users u ON u.id = a.user_id WHERE a.user_id = ?`).bind(playerId).first<any>();
  const event = {
    event: "avatar.moved",
    data: {
      playerId: avatar.playerId, displayName: avatar.displayName, gridX: avatar.gridX,
      gridY: avatar.gridY, facing: avatar.facing, appearance: JSON.parse(String(avatar.appearanceJson ?? "{}"))
    }
  };
  const roomId = c.env.DISTRICT_ROOM.idFromName(current.districtId);
  await c.env.DISTRICT_ROOM.get(roomId).fetch("https://district-room/event", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(event)
  });
  return c.json({ success: true, data: event.data });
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
    await incrementDailyActivity(c.env.DB, playerId, "land_purchases", Date.now());
    await recordCityEventActivity(c.env.DB, playerId, "land_purchases", Date.now());
    await awardEligibleAchievements(c.env.DB, playerId);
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

app.post("/api/v1/plots/:id/buildings", async c => {
  const parsed = z.object({ buildingType: z.string().min(2).max(40) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_BUILDING" } }, 400);
  const playerId = c.get("playerId"), plotId = c.req.param("id"), type = parsed.data.buildingType;
  const plot = await c.env.DB.prepare("SELECT id, owner_id AS ownerId FROM plots WHERE id = ?").bind(plotId).first<{id:string;ownerId:string|null}>();
  if (!plot) return c.json({ success: false, error: { code: "PLOT_NOT_FOUND" } }, 404);
  if (plot.ownerId !== playerId) return c.json({ success: false, error: { code: "PLOT_NOT_OWNED" } }, 403);
  const catalog = await c.env.DB.prepare("SELECT type, name, base_cost AS baseCost, max_level AS maxLevel FROM building_catalog WHERE type = ?").bind(type).first<{type:string;name:string;baseCost:number;maxLevel:number}>();
  if (!catalog) return c.json({ success: false, error: { code: "BUILDING_TYPE_NOT_FOUND" } }, 404);
  const existing = await c.env.DB.prepare(`SELECT id FROM buildings WHERE plot_id = ? UNION ALL SELECT id FROM road_segments WHERE plot_id = ? UNION ALL SELECT id FROM player_depots WHERE plot_id = ? UNION ALL SELECT id FROM player_service_stations WHERE plot_id = ? UNION ALL SELECT id FROM player_repair_workshops WHERE plot_id = ? LIMIT 1`).bind(plotId, plotId, plotId, plotId, plotId).first();
  if (existing) return c.json({ success: false, error: { code: "PLOT_ALREADY_BUILT" } }, 409);
  const buildingId = crypto.randomUUID(), businessId = crypto.randomUUID(), now = Date.now();
  const batch = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM road_segments WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_depots WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_service_stations WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_repair_workshops WHERE plot_id = ?)`).bind(catalog.baseCost, now, playerId, catalog.baseCost, plotId, plotId, plotId, plotId, plotId),
    c.env.DB.prepare("INSERT INTO buildings (id, plot_id, building_type, level, state, created_at, last_economy_at) SELECT ?, ?, ?, 1, 'ACTIVE', ?, ? WHERE changes() = 1").bind(buildingId, plotId, type, now, now),
    c.env.DB.prepare("INSERT INTO businesses (id, owner_id, building_id, business_type, last_processed_at, config_json) SELECT ?, ?, ?, ?, ?, '{}' WHERE changes() = 1").bind(businessId, playerId, buildingId, type, now),
    c.env.DB.prepare("INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at) SELECT ?, ?, 'CREDITS', ?, 'BUILDING_CONSTRUCTION', ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), playerId, -catalog.baseCost, buildingId, now)
  ]);
  if ((batch[0]?.meta?.changes ?? 0) !== 1) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ success: false, error: { code: wallet && wallet.credits < catalog.baseCost ? "INSUFFICIENT_FUNDS" : "CONSTRUCTION_CONFLICT" } }, 409);
  }
  if ((batch[1]?.meta?.changes ?? 0) !== 1) return c.json({ success: false, error: { code: "PLOT_ALREADY_BUILT" } }, 409);
  await incrementDailyActivity(c.env.DB, playerId, "buildings", now);
  await recordCityEventActivity(c.env.DB, playerId, "buildings", now);
  await awardEligibleAchievements(c.env.DB, playerId);
  const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
  return c.json({ success: true, data: { balance: wallet?.credits ?? 0, building: { id: buildingId, type: catalog.type, name: catalog.name, level: 1 } } });
});

const ECONOMY_HOUR_MS = 60 * 60 * 1000;
const ECONOMY_MAX_OFFLINE_HOURS = 6;

type BuildingEconomyConfig = {
  incomePerHour: number;
  upkeepPerHour: number;
  resourceCode: string | null;
  resourcePerHour: number;
};

function readBuildingEconomy(value: string): BuildingEconomyConfig {
  try {
    const parsed = JSON.parse(value) as Partial<BuildingEconomyConfig>;
    return {
      incomePerHour: Math.max(0, Math.floor(Number(parsed.incomePerHour) || 0)),
      upkeepPerHour: Math.max(0, Math.floor(Number(parsed.upkeepPerHour) || 0)),
      resourceCode: typeof parsed.resourceCode === "string" ? parsed.resourceCode : null,
      resourcePerHour: Math.max(0, Math.floor(Number(parsed.resourcePerHour) || 0))
    };
  } catch {
    return { incomePerHour: 0, upkeepPerHour: 0, resourceCode: null, resourcePerHour: 0 };
  }
}

async function settleBuildingEconomy(db: D1Database, playerId: string, now: number) {
  await db.prepare("INSERT OR IGNORE INTO player_warehouses (user_id, level, created_at) VALUES (?, 1, ?)")
    .bind(playerId, now).run();
  const owned = await db.prepare(`SELECT b.id, b.plot_id AS plotId, b.level, b.last_economy_at AS lastEconomyAt,
    b.state, bc.name, bc.economy_json AS economyJson, bc.base_cost AS baseCost, bc.max_level AS maxLevel
    FROM buildings b JOIN plots p ON p.id = b.plot_id
    JOIN building_catalog bc ON bc.type = b.building_type
    WHERE p.owner_id = ? ORDER BY b.created_at`).bind(playerId)
    .all<{id:string;plotId:string;level:number;lastEconomyAt:number;state:string;name:string;economyJson:string;baseCost:number;maxLevel:number}>();

  let settledCredits = 0;
  const produced: Record<string, number> = {};
  const buildings = (owned.results ?? []).map(row => {
    const config = readBuildingEconomy(row.economyJson ?? "{}");
    return {
      id: row.id, plotId: row.plotId, name: row.name, level: row.level, state: row.state,
      maxLevel: row.maxLevel, upgradeCost: row.level < row.maxLevel ? buildingUpgradeCost(row.baseCost, row.level) : null,
      incomePerHour: config.incomePerHour * row.level,
      upkeepPerHour: config.upkeepPerHour * row.level,
      netPerHour: (config.incomePerHour - config.upkeepPerHour) * row.level,
      resourceCode: config.resourceCode,
      resourcePerHour: config.resourcePerHour * row.level
    };
  });

  for (const row of owned.results ?? []) {
    if (row.state !== "ACTIVE") continue;
    const config = readBuildingEconomy(row.economyJson ?? "{}");
    if (!row.lastEconomyAt || row.lastEconomyAt <= 0) {
      await db.prepare("UPDATE buildings SET last_economy_at = ? WHERE id = ? AND last_economy_at = 0")
        .bind(now, row.id).run();
      continue;
    }
    const elapsedHours = Math.floor((now - row.lastEconomyAt) / ECONOMY_HOUR_MS);
    if (elapsedHours < 1) continue;
    const hours = Math.min(elapsedHours, ECONOMY_MAX_OFFLINE_HOURS);
    const nextCursor = elapsedHours > ECONOMY_MAX_OFFLINE_HOURS
      ? now
      : row.lastEconomyAt + hours * ECONOMY_HOUR_MS;
    const gross = config.incomePerHour * row.level * hours;
    const upkeep = config.upkeepPerHour * row.level * hours;
    const net = Math.max(0, gross - upkeep);
    const resourceAmount = config.resourceCode ? config.resourcePerHour * row.level * hours : 0;
    const statements = [
      db.prepare("UPDATE buildings SET last_economy_at = ? WHERE id = ? AND last_economy_at = ? AND state = 'ACTIVE'")
        .bind(nextCursor, row.id, row.lastEconomyAt),
      db.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1")
        .bind(net, now, playerId),
      db.prepare("INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at) SELECT ?, ?, 'CREDITS', ?, 'BUILDING_NET_INCOME', ?, ? WHERE changes() = 1")
        .bind(crypto.randomUUID(), playerId, net, row.id, now)
    ];
    if (config.resourceCode && resourceAmount > 0) {
      statements.push(db.prepare(`INSERT INTO inventories (user_id, resource_id, quantity, reserved_quantity)
        SELECT ?, id, ?, 0 FROM resources WHERE code = ? AND changes() = 1
          AND (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE user_id = ?) + ?
            <= COALESCE((SELECT 1000 + (level - 1) * 500 FROM player_warehouses WHERE user_id = ?), 1000)
        ON CONFLICT(user_id, resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
        .bind(playerId, resourceAmount, config.resourceCode, playerId, resourceAmount, playerId));
    }
    const result = await db.batch(statements);
    if ((result[0]?.meta?.changes ?? 0) === 1 && (result[1]?.meta?.changes ?? 0) === 1) {
      settledCredits += net;
      if (config.resourceCode && resourceAmount > 0 && (result[3]?.meta?.changes ?? 0) === 1) {
        produced[config.resourceCode] = (produced[config.resourceCode] ?? 0) + resourceAmount;
      }
    }
  }

  const [wallet, inventory, warehouse] = await Promise.all([
    db.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>(),
    db.prepare(`SELECT r.code, r.name, i.quantity FROM inventories i
      JOIN resources r ON r.id = i.resource_id WHERE i.user_id = ? AND i.quantity > 0
      ORDER BY r.category, r.code`).bind(playerId).all<{code:string;name:string;quantity:number}>(),
    db.prepare(`SELECT level, 1000 + (level - 1) * 500 AS capacity,
      (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE user_id = ?) AS used
      FROM player_warehouses WHERE user_id = ?`).bind(playerId, playerId)
      .first<{level:number;capacity:number;used:number}>()
  ]);
  return {
    balance: wallet?.credits ?? 0,
    settledCredits,
    incomePerHour: buildings.filter(item => item.state === "ACTIVE").reduce((sum, item) => sum + item.incomePerHour, 0),
    upkeepPerHour: buildings.filter(item => item.state === "ACTIVE").reduce((sum, item) => sum + item.upkeepPerHour, 0),
    netPerHour: buildings.filter(item => item.state === "ACTIVE").reduce((sum, item) => sum + item.netPerHour, 0),
    buildings,
    produced,
    inventory: inventory.results ?? [],
    warehouse: {
      level: warehouse?.level ?? 1, capacity: warehouse?.capacity ?? WAREHOUSE_BASE_CAPACITY,
      used: warehouse?.used ?? 0,
      upgradeCost: warehouse && warehouse.level < WAREHOUSE_MAX_LEVEL ? warehouseUpgradeCost(warehouse.level) : null,
      maxLevel: WAREHOUSE_MAX_LEVEL
    }
  };
}

app.get("/api/v1/player/economy", async c => {
  const data = await settleBuildingEconomy(c.env.DB, c.get("playerId"), Date.now());
  return c.json({ success: true, data });
});

app.get("/api/v1/player/warehouse", async c => {
  const playerId = c.get("playerId"), now = Date.now();
  await c.env.DB.prepare("INSERT OR IGNORE INTO player_warehouses (user_id, level, created_at) VALUES (?, 1, ?)")
    .bind(playerId, now).run();
  const row = await c.env.DB.prepare(`SELECT level, 1000 + (level - 1) * 500 AS capacity,
    (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE user_id = ?) AS used
    FROM player_warehouses WHERE user_id = ?`).bind(playerId, playerId)
    .first<{level:number;capacity:number;used:number}>();
  return c.json({ success: true, data: { level: row?.level ?? 1, capacity: row?.capacity ?? 1000,
    used: row?.used ?? 0, maxLevel: WAREHOUSE_MAX_LEVEL,
    upgradeCost: row && row.level < WAREHOUSE_MAX_LEVEL ? warehouseUpgradeCost(row.level) : null }});
});

app.post("/api/v1/player/warehouse/upgrade", async c => {
  const playerId = c.get("playerId"), now = Date.now();
  await c.env.DB.prepare("INSERT OR IGNORE INTO player_warehouses (user_id, level, created_at) VALUES (?, 1, ?)")
    .bind(playerId, now).run();
  const current = await c.env.DB.prepare("SELECT level FROM player_warehouses WHERE user_id = ?")
    .bind(playerId).first<{level:number}>();
  if (!current) return c.json({ success: false, error: { code: "WAREHOUSE_NOT_FOUND" } }, 404);
  if (current.level >= WAREHOUSE_MAX_LEVEL) return c.json({ success: false, error: { code: "WAREHOUSE_MAX_LEVEL" } }, 409);
  const cost = warehouseUpgradeCost(current.level), nextLevel = current.level + 1;
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE player_warehouses SET level = level + 1 WHERE user_id = ? AND level = ? AND level < ?
      AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?)`)
      .bind(playerId, current.level, WAREHOUSE_MAX_LEVEL, playerId, cost),
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND changes() = 1 AND credits >= ?")
      .bind(cost, now, playerId, cost),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'WAREHOUSE_UPGRADE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), playerId, -cost, `warehouse-level-${nextLevel}`, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[1]?.meta?.changes ?? 0) !== 1) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ success: false, error: { code: wallet && wallet.credits < cost ? "INSUFFICIENT_FUNDS" : "WAREHOUSE_UPGRADE_CONFLICT" } }, 409);
  }
  const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
  return c.json({ success: true, data: { level: nextLevel, capacity: warehouseCapacity(nextLevel),
    upgradeCost: nextLevel < WAREHOUSE_MAX_LEVEL ? warehouseUpgradeCost(nextLevel) : null,
    paid: cost, balance: wallet?.credits ?? 0, maxLevel: WAREHOUSE_MAX_LEVEL }});
});



function buildingUpgradeCost(baseCost: number, currentLevel: number): number {
  return Math.max(1, Math.ceil(baseCost * currentLevel * 0.75));
}

app.post("/api/v1/buildings/:id/upgrade", async c => {
  const playerId = c.get("playerId"), buildingId = c.req.param("id"), now = Date.now();
  // Settle the previous level first so elapsed income is never retroactively paid at the new rate.
  await settleBuildingEconomy(c.env.DB, playerId, now);
  const building = await c.env.DB.prepare(`SELECT b.id, b.level, b.state, bc.type, bc.name,
    bc.base_cost AS baseCost, bc.max_level AS maxLevel, p.owner_id AS ownerId
    FROM buildings b JOIN building_catalog bc ON bc.type = b.building_type
    JOIN plots p ON p.id = b.plot_id
    WHERE b.id = ? AND p.owner_id = ?`)
    .bind(buildingId, playerId)
    .first<{id:string;level:number;state:string;type:string;name:string;baseCost:number;maxLevel:number;ownerId:string}>();
  if (!building) return c.json({ success: false, error: { code: "BUILDING_NOT_FOUND" } }, 404);
  if (building.state !== "ACTIVE") return c.json({ success: false, error: { code: "BUILDING_INACTIVE" } }, 409);
  if (building.level >= building.maxLevel) return c.json({ success: false, error: { code: "BUILDING_MAX_LEVEL" } }, 409);
  const cost = buildingUpgradeCost(building.baseCost, building.level);
  const nextLevel = building.level + 1;
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE buildings SET level = level + 1
      WHERE id = ? AND level = ? AND state = 'ACTIVE'
        AND EXISTS (SELECT 1 FROM plots WHERE plots.id = buildings.plot_id AND plots.owner_id = ?)
        AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?)`)
      .bind(buildingId, building.level, playerId, playerId, cost),
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND changes() = 1 AND credits >= ?")
      .bind(cost, now, playerId, cost),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'BUILDING_UPGRADE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), playerId, -cost, buildingId, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[1]?.meta?.changes ?? 0) !== 1) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ success: false, error: { code: wallet && wallet.credits < cost ? "INSUFFICIENT_FUNDS" : "BUILDING_UPGRADE_CONFLICT" } }, 409);
  }
  const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
  return c.json({ success: true, data: {
    buildingId, buildingName: building.name, previousLevel: building.level,
    level: nextLevel, maxLevel: building.maxLevel, cost,
    nextUpgradeCost: nextLevel < building.maxLevel ? buildingUpgradeCost(building.baseCost, nextLevel) : null,
    balance: wallet?.credits ?? 0,
    productionSpeedBonusPercent: Math.round((1 - 1 / (1 + (nextLevel - 1) * 0.055)) * 100)
  }});
});



type ProductionRecipeRow = {
  id: string; output_resource_id: string; output_quantity: number; duration_sec: number;
  config_json: string; outputCode?: string; outputName?: string;
};

function readRecipeConfig(value: string): { name: string; buildingTypes: string[] } {
  try {
    const parsed = JSON.parse(value) as { name?: unknown; buildingTypes?: unknown };
    return {
      name: typeof parsed.name === "string" ? parsed.name : "Производственный рецепт",
      buildingTypes: Array.isArray(parsed.buildingTypes) ? parsed.buildingTypes.filter((item): item is string => typeof item === "string") : []
    };
  } catch { return { name: "Производственный рецепт", buildingTypes: [] }; }
}


async function advanceAutomatedProduction(db: D1Database, playerId: string, now: number) {
  const businesses = await db.prepare(`SELECT bs.id, bs.business_type AS buildingType, bs.auto_recipe_id AS recipeId,
    b.level, b.state
    FROM businesses bs JOIN buildings b ON b.id = bs.building_id
    WHERE bs.owner_id = ? AND bs.auto_enabled = 1
    ORDER BY bs.last_processed_at`).bind(playerId)
    .all<{id:string;buildingType:string;recipeId:string|null;level:number;state:string}>();

  for (const business of businesses.results ?? []) {
    if (business.state !== "ACTIVE" || !business.recipeId) continue;

    const running = await db.prepare(`SELECT pj.id, pj.completes_at AS completesAt,
      pr.output_resource_id AS outputResourceId, pr.output_quantity AS outputQuantity
      FROM production_jobs pj JOIN production_recipes pr ON pr.id = pj.recipe_id
      WHERE pj.business_id = ? AND pj.status = 'RUNNING' LIMIT 1`)
      .bind(business.id)
      .first<{id:string;completesAt:number;outputResourceId:string;outputQuantity:number}>();

    if (running) {
      if (running.completesAt > now) continue;
      const collected = await db.batch([
        db.prepare(`UPDATE production_jobs SET status = 'COMPLETED'
          WHERE id = ? AND status = 'RUNNING' AND completes_at <= ?
            AND (SELECT COALESCE(SUM(quantity), 0) FROM business_inventories WHERE business_id = ?) + ?
              <= (SELECT 500 + (level - 1) * 250 FROM buildings WHERE id = (SELECT building_id FROM businesses WHERE id = ?))`)
          .bind(running.id, now, business.id, running.outputQuantity, business.id),
        db.prepare(`INSERT INTO business_inventories (business_id,resource_id,quantity,reserved_quantity)
          SELECT ?, ?, ?, 0 WHERE changes() = 1
          ON CONFLICT(business_id,resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
          .bind(business.id, running.outputResourceId, running.outputQuantity)
      ]);
      if ((collected[0]?.meta?.changes ?? 0) !== 1) continue;
    }

    const recipe = await db.prepare(`SELECT pr.id, pr.duration_sec AS durationSec
      FROM production_recipes pr WHERE pr.id = ?`)
      .bind(business.recipeId)
      .first<{id:string;durationSec:number}>();
    if (!recipe) continue;

    const inputs = await db.prepare("SELECT resource_id AS resourceId, quantity FROM recipe_inputs WHERE recipe_id = ? ORDER BY resource_id")
      .bind(recipe.id).all<{resourceId:string;quantity:number}>();
    if (!inputs.results?.length) continue;

    const inputCount = inputs.results.length;
    const placeholders = inputs.results.map(() => "?").join(",");
    const durationSec = Math.max(60, Math.ceil(recipe.durationSec / (1 + Math.max(0, business.level - 1) * 0.055)));
    const jobId = crypto.randomUUID();
    const completesAt = now + durationSec * 1000;

    const consume = db.prepare(`UPDATE business_inventories
      SET quantity = quantity - (
        SELECT ri.quantity FROM recipe_inputs ri WHERE ri.recipe_id = ? AND ri.resource_id = business_inventories.resource_id
      )
      WHERE business_id = ? AND resource_id IN (${placeholders})
        AND quantity - reserved_quantity >= (
          SELECT ri.quantity FROM recipe_inputs ri WHERE ri.recipe_id = ? AND ri.resource_id = business_inventories.resource_id
        )
        AND EXISTS (SELECT 1 FROM businesses bs JOIN buildings b ON b.id = bs.building_id
          WHERE bs.id = ? AND bs.owner_id = ? AND bs.auto_enabled = 1
            AND bs.auto_recipe_id = ? AND b.state = 'ACTIVE')
        AND NOT EXISTS (SELECT 1 FROM production_jobs pj WHERE pj.business_id = ? AND pj.status = 'RUNNING')
        AND NOT EXISTS (SELECT 1 FROM recipe_inputs ri LEFT JOIN business_inventories i
          ON i.business_id = ? AND i.resource_id = ri.resource_id
          WHERE ri.recipe_id = ? AND (i.resource_id IS NULL OR i.quantity - i.reserved_quantity < ri.quantity))`)
      .bind(recipe.id, business.id, ...inputs.results.map(item => item.resourceId), recipe.id,
        business.id, playerId, recipe.id, business.id, business.id, recipe.id);

    await db.batch([
      consume,
      db.prepare(`INSERT INTO production_jobs (id,business_id,recipe_id,started_at,completes_at,status)
        SELECT ?, ?, ?, ?, ?, 'RUNNING' WHERE changes() = ?
          AND EXISTS (SELECT 1 FROM businesses WHERE id = ? AND owner_id = ?
            AND auto_enabled = 1 AND auto_recipe_id = ?)`)
        .bind(jobId, business.id, recipe.id, now, completesAt, inputCount, business.id, playerId, recipe.id)
    ]);
  }
}

async function runProductionAutomationTick(db: D1Database, now: number) {
  const owners = await db.prepare(`SELECT ownerId FROM (
    SELECT bs.owner_id AS ownerId, COALESCE(w.last_automation_at, 0) AS lastAutomationAt
    FROM businesses bs LEFT JOIN player_warehouses w ON w.user_id = bs.owner_id
    WHERE bs.auto_enabled = 1 GROUP BY bs.owner_id
  ) ORDER BY lastAutomationAt, ownerId LIMIT 100`).all<{ownerId:string}>();
  for (const owner of owners.results ?? []) {
    await db.prepare("INSERT OR IGNORE INTO player_warehouses (user_id, level, created_at) VALUES (?, 1, ?)")
      .bind(owner.ownerId, now).run();
    await advanceAutomatedProduction(db, owner.ownerId, now);
    await db.prepare("UPDATE player_warehouses SET last_automation_at = ? WHERE user_id = ?")
      .bind(now, owner.ownerId).run();
  }
}

async function settleLogisticsTransfers(db: D1Database, ownerId: string, now: number) {
  const pending = await db.prepare(`SELECT lt.id, lt.business_id AS businessId, lt.resource_id AS resourceId,
    lt.vehicle_id AS vehicleId, lt.direction, lt.quantity, lt.status, COALESCE(vc.cargo_capacity, 100) AS cargoCapacity
    FROM logistics_transfers lt
    LEFT JOIN player_vehicles pv ON pv.id = lt.vehicle_id
    LEFT JOIN logistics_vehicle_catalog vc ON vc.code = pv.vehicle_code
    WHERE lt.owner_id = ? AND lt.status IN ('IN_TRANSIT','WAITING_SPACE') AND lt.arrives_at <= ?
    ORDER BY lt.arrives_at LIMIT 100`).bind(ownerId, now)
    .all<{id:string;businessId:string;resourceId:string;vehicleId:string|null;direction:string;quantity:number;status:string;cargoCapacity:number}>();
  for (const item of pending.results ?? []) {
    const isBusiness = item.direction === "TO_BUSINESS";
    const capacityGuard = isBusiness
      ? `AND (SELECT COALESCE(SUM(quantity),0) FROM business_inventories WHERE business_id = ?) + ?
          <= (SELECT 500 + (level - 1) * 250 FROM buildings WHERE id = (SELECT building_id FROM businesses WHERE id = ?))`
      : `AND (SELECT COALESCE(SUM(quantity),0) FROM inventories WHERE user_id = ?) + ?
          <= COALESCE((SELECT 1000 + (level - 1) * 500 FROM player_warehouses WHERE user_id = ?),1000)`;
    const destination = isBusiness
      ? db.prepare(`INSERT INTO business_inventories (business_id,resource_id,quantity,reserved_quantity)
          SELECT ?, ?, ?, 0 WHERE changes() = 1
          ON CONFLICT(business_id,resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
        .bind(item.businessId, item.resourceId, item.quantity)
      : db.prepare(`INSERT INTO inventories (user_id,resource_id,quantity,reserved_quantity)
          SELECT ?, ?, ?, 0 WHERE changes() = 1
          ON CONFLICT(user_id,resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
        .bind(ownerId, item.resourceId, item.quantity);
    const capacityBindings = isBusiness
      ? [item.businessId, item.quantity, item.businessId]
      : [ownerId, item.quantity, ownerId];
    const result = await db.batch([
      db.prepare(`UPDATE logistics_transfers SET status = 'DELIVERED'
        WHERE id = ? AND owner_id = ? AND status IN ('IN_TRANSIT','WAITING_SPACE') AND arrives_at <= ? ${capacityGuard}`)
        .bind(item.id, ownerId, now, ...capacityBindings),
      destination,
      db.prepare(`INSERT INTO vehicle_wear_operations (id,transfer_id,vehicle_id,wear,created_at)
        SELECT ?, ?, ?, ?, ? WHERE ? IS NOT NULL
          AND EXISTS (SELECT 1 FROM logistics_transfers WHERE id = ? AND owner_id = ? AND status = 'DELIVERED')
        ON CONFLICT(transfer_id) DO NOTHING`)
        .bind(crypto.randomUUID(), item.id, item.vehicleId, vehicleWear(item.quantity, item.cargoCapacity), now, item.vehicleId, item.id, ownerId),
      db.prepare(`UPDATE player_vehicles SET condition = MAX(0, condition - (SELECT wear FROM vehicle_wear_operations WHERE transfer_id = ?))
        WHERE id = ? AND owner_id = ? AND EXISTS (SELECT 1 FROM vehicle_wear_operations WHERE transfer_id = ?)
          AND changes() = 1`)
        .bind(item.id, item.vehicleId, ownerId, item.id),
      db.prepare("UPDATE player_vehicles SET status = 'AVAILABLE' WHERE id = ? AND owner_id = ? AND status = 'IN_SERVICE' AND NOT EXISTS (SELECT 1 FROM logistics_transfers WHERE id = ? AND status IN ('IN_TRANSIT','WAITING_SPACE'))")
        .bind(item.vehicleId, ownerId, item.id)
    ]);
    if ((result[0]?.meta?.changes ?? 0) !== 1) {
      await db.batch([
        db.prepare("UPDATE logistics_transfers SET status = 'WAITING_SPACE' WHERE id = ? AND owner_id = ? AND status IN ('IN_TRANSIT','WAITING_SPACE') AND arrives_at <= ?")
          .bind(item.id, ownerId, now),
        db.prepare("UPDATE player_vehicles SET status = 'AVAILABLE' WHERE id = ? AND owner_id = ? AND status = 'IN_SERVICE'")
          .bind(item.vehicleId, ownerId)
      ]);
    }
  }
}

app.get("/api/v1/production", async c => {
  const playerId = c.get("playerId"), now = Date.now();
  await advanceAutomatedProduction(c.env.DB, playerId, now);
  const [businesses, recipes, jobs, inventory, businessInventory] = await Promise.all([
    c.env.DB.prepare(`SELECT bs.id, bs.business_type AS buildingType, bs.building_id AS buildingId,
      bs.auto_enabled AS autoEnabled, bs.auto_recipe_id AS autoRecipeId,
      bc.name AS buildingName, b.level, b.state
      FROM businesses bs JOIN buildings b ON b.id = bs.building_id
      JOIN building_catalog bc ON bc.type = b.building_type
      WHERE bs.owner_id = ? ORDER BY bs.last_processed_at`).bind(playerId).all(),
    c.env.DB.prepare(`SELECT pr.id, pr.output_quantity AS outputQuantity, pr.duration_sec AS durationSec,
      pr.config_json AS configJson, output.code AS outputCode, output.name AS outputName,
      ri.resource_id AS inputResourceId, input.code AS inputCode, input.name AS inputName, ri.quantity AS inputQuantity
      FROM production_recipes pr JOIN resources output ON output.id = pr.output_resource_id
      LEFT JOIN recipe_inputs ri ON ri.recipe_id = pr.id
      LEFT JOIN resources input ON input.id = ri.resource_id
      ORDER BY pr.id, input.code`).all(),
    c.env.DB.prepare(`SELECT pj.id, pj.business_id AS businessId, pj.recipe_id AS recipeId,
      pj.started_at AS startedAt, pj.completes_at AS completesAt, pj.status,
      output.code AS outputCode, output.name AS outputName, pr.output_quantity AS outputQuantity,
      bc.name AS buildingName
      FROM production_jobs pj JOIN businesses bs ON bs.id = pj.business_id
      JOIN buildings b ON b.id = bs.building_id JOIN building_catalog bc ON bc.type = b.building_type
      JOIN production_recipes pr ON pr.id = pj.recipe_id JOIN resources output ON output.id = pr.output_resource_id
      WHERE bs.owner_id = ? ORDER BY pj.started_at DESC LIMIT 30`).bind(playerId).all(),
    c.env.DB.prepare(`SELECT r.code, r.name, i.quantity, i.reserved_quantity AS reservedQuantity
      FROM inventories i JOIN resources r ON r.id = i.resource_id WHERE i.user_id = ? ORDER BY r.code`).bind(playerId).all(),
    c.env.DB.prepare(`SELECT bi.business_id AS businessId, r.code, r.name, bi.quantity, bi.reserved_quantity AS reservedQuantity
      FROM business_inventories bi JOIN businesses bs ON bs.id = bi.business_id
      JOIN resources r ON r.id = bi.resource_id WHERE bs.owner_id = ? ORDER BY bi.business_id, r.code`).bind(playerId).all()
  ]);
  const grouped = new Map<string, any>();
  for (const row of recipes.results ?? []) {
    const recipe = grouped.get(row.id) ?? {
      id: row.id, name: readRecipeConfig(row.configJson).name,
      buildingTypes: readRecipeConfig(row.configJson).buildingTypes,
      outputCode: row.outputCode, outputName: row.outputName,
      outputQuantity: row.outputQuantity, durationSec: row.durationSec, inputs: []
    };
    if (row.inputCode) recipe.inputs.push({ code: row.inputCode, name: row.inputName, quantity: row.inputQuantity });
    grouped.set(row.id, recipe);
  }
  const recipeList = Array.from(grouped.values());
  const businessList = (businesses.results ?? []).map((business: any) => ({
    ...business,
    inventory: (businessInventory.results ?? []).filter((item: any) => item.businessId === business.id),
    storageCapacity: businessStorageCapacity(business.level),
    recipes: recipeList.filter(recipe => recipe.buildingTypes.includes(business.buildingType))
      .map(recipe => ({ ...recipe, durationSec: Math.max(60, Math.ceil(recipe.durationSec / (1 + Math.max(0, business.level - 1) * 0.055))) }))
  }));
  return c.json({ success: true, data: {
    businesses: businessList, jobs: jobs.results ?? [],
    recipes: recipeList, inventory: inventory.results ?? [], serverTime: Date.now()
  }});
});

app.post("/api/v1/production/jobs", async c => {
  const parsed = z.object({ businessId: z.string().min(1).max(100), recipeId: z.string().min(1).max(100) })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_PRODUCTION_JOB" } }, 400);
  const playerId = c.get("playerId"), now = Date.now(), id = crypto.randomUUID();
  const business = await c.env.DB.prepare(`SELECT bs.id, bs.building_type AS buildingType, b.level, b.state
    FROM businesses bs JOIN buildings b ON b.id = bs.building_id
    WHERE bs.id = ? AND bs.owner_id = ?`).bind(parsed.data.businessId, playerId)
    .first<{id:string;buildingType:string;level:number;state:string}>();
  if (!business) return c.json({ success: false, error: { code: "BUSINESS_NOT_FOUND" } }, 404);
  if (business.state !== "ACTIVE") return c.json({ success: false, error: { code: "BUILDING_INACTIVE" } }, 409);
  const recipe = await c.env.DB.prepare(`SELECT id, output_quantity AS outputQuantity, duration_sec AS durationSec,
    config_json AS configJson FROM production_recipes WHERE id = ?`).bind(parsed.data.recipeId)
    .first<{id:string;outputQuantity:number;durationSec:number;configJson:string}>();
  if (!recipe || !readRecipeConfig(recipe.configJson).buildingTypes.includes(business.buildingType))
    return c.json({ success: false, error: { code: "RECIPE_NOT_AVAILABLE_FOR_BUILDING" } }, 409);
  const inputs = await c.env.DB.prepare("SELECT resource_id AS resourceId, quantity FROM recipe_inputs WHERE recipe_id = ? ORDER BY resource_id")
    .bind(recipe.id).all<{resourceId:string;quantity:number}>();
  if (!inputs.results?.length) return c.json({ success: false, error: { code: "RECIPE_HAS_NO_INPUTS" } }, 409);
  const inputCount = inputs.results.length;
  const placeholders = inputs.results.map(() => "?").join(",");
  const consume = c.env.DB.prepare(`UPDATE business_inventories
    SET quantity = quantity - (
      SELECT ri.quantity FROM recipe_inputs ri WHERE ri.recipe_id = ? AND ri.resource_id = business_inventories.resource_id
    )
    WHERE business_id = ? AND resource_id IN (${placeholders})
      AND quantity - reserved_quantity >= (
        SELECT ri.quantity FROM recipe_inputs ri WHERE ri.recipe_id = ? AND ri.resource_id = business_inventories.resource_id
      )
      AND EXISTS (SELECT 1 FROM businesses bs JOIN buildings b ON b.id = bs.building_id
        WHERE bs.id = ? AND bs.owner_id = ? AND b.state = 'ACTIVE')
      AND NOT EXISTS (SELECT 1 FROM production_jobs pj WHERE pj.business_id = ? AND pj.status = 'RUNNING')
      AND NOT EXISTS (SELECT 1 FROM recipe_inputs ri LEFT JOIN business_inventories i
        ON i.business_id = ? AND i.resource_id = ri.resource_id
        WHERE ri.recipe_id = ? AND (i.resource_id IS NULL OR i.quantity - i.reserved_quantity < ri.quantity))`)
    .bind(recipe.id, parsed.data.businessId, ...inputs.results.map(item => item.resourceId), recipe.id,
      parsed.data.businessId, playerId, parsed.data.businessId, parsed.data.businessId, recipe.id);
  const durationSec = Math.max(60, Math.ceil(recipe.durationSec / (1 + Math.max(0, business.level - 1) * 0.055)));
  const completesAt = now + durationSec * 1000;
  const result = await c.env.DB.batch([
    consume,
    c.env.DB.prepare(`INSERT INTO production_jobs (id,business_id,recipe_id,started_at,completes_at,status)
      SELECT ?, ?, ?, ?, ?, 'RUNNING' WHERE changes() = ?`)
      .bind(id, parsed.data.businessId, recipe.id, now, completesAt, inputCount)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== inputCount || (result[1]?.meta?.changes ?? 0) !== 1) {
    return c.json({ success: false, error: { code: "INSUFFICIENT_INPUTS_OR_PRODUCTION_BUSY" } }, 409);
  }
  return c.json({ success: true, data: { job: { id, businessId: parsed.data.businessId, recipeId: recipe.id,
    startedAt: now, completesAt, durationSec, status: "RUNNING" } } });
});

app.post("/api/v1/production/businesses/:id/automation", async c => {
  const parsed = z.object({
    enabled: z.boolean(),
    recipeId: z.string().min(1).max(100).nullable()
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_AUTOMATION_SETTINGS" } }, 400);

  const playerId = c.get("playerId"), businessId = c.req.param("id");
  const business = await c.env.DB.prepare(`SELECT bs.id, bs.business_type AS buildingType, b.state
    FROM businesses bs JOIN buildings b ON b.id = bs.building_id
    WHERE bs.id = ? AND bs.owner_id = ?`).bind(businessId, playerId)
    .first<{id:string;buildingType:string;state:string}>();
  if (!business) return c.json({ success: false, error: { code: "BUSINESS_NOT_FOUND" } }, 404);
  if (business.state !== "ACTIVE") return c.json({ success: false, error: { code: "BUILDING_INACTIVE" } }, 409);

  if (parsed.data.enabled) {
    if (!parsed.data.recipeId) return c.json({ success: false, error: { code: "AUTOMATION_RECIPE_REQUIRED" } }, 400);
    const recipe = await c.env.DB.prepare("SELECT config_json AS configJson FROM production_recipes WHERE id = ?")
      .bind(parsed.data.recipeId).first<{configJson:string}>();
    if (!recipe || !readRecipeConfig(recipe.configJson).buildingTypes.includes(business.buildingType))
      return c.json({ success: false, error: { code: "RECIPE_NOT_AVAILABLE_FOR_BUILDING" } }, 409);
  }

  await c.env.DB.prepare(`UPDATE businesses SET auto_enabled = ?, auto_recipe_id = ?
    WHERE id = ? AND owner_id = ?`)
    .bind(parsed.data.enabled ? 1 : 0, parsed.data.recipeId, businessId, playerId).run();

  return c.json({ success: true, data: {
    businessId, autoEnabled: parsed.data.enabled, autoRecipeId: parsed.data.recipeId
  }});
});

app.get("/api/v1/logistics", async c => {
  const ownerId = c.get("playerId"), now = Date.now();
  await settleLogisticsTransfers(c.env.DB, ownerId, now);
  const [businesses, transfers, central, localStocks, fleet, vehicleCatalog, roads, roadBuildSites, depots, depotBuildSites, fleetCount, serviceStations, serviceStationBuildSites, repairWorkshops, repairWorkshopBuildSites] = await Promise.all([
    c.env.DB.prepare(`SELECT bs.id, bc.name AS buildingName, bs.business_type AS businessType, b.level,
      p.grid_x AS gridX, p.grid_y AS gridY,
      500 + (b.level - 1) * 250 AS storageCapacity,
      (SELECT COALESCE(SUM(quantity),0) FROM business_inventories WHERE business_id = bs.id) AS storageUsed
      FROM businesses bs JOIN buildings b ON b.id = bs.building_id
      JOIN plots p ON p.id = b.plot_id
      JOIN building_catalog bc ON bc.type = b.building_type
      WHERE bs.owner_id = ? ORDER BY bs.id`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT lt.id, lt.business_id AS businessId, lt.vehicle_id AS vehicleId, bc.name AS buildingName,
      p.grid_x AS gridX, p.grid_y AS gridY, dp.grid_x AS depotGridX, dp.grid_y AS depotGridY,
      r.code AS resourceCode, r.name AS resourceName, lt.direction, lt.quantity, lt.fee,
      lt.status, lt.departure_at AS departureAt, lt.arrives_at AS arrivesAt
      FROM logistics_transfers lt JOIN businesses bs ON bs.id = lt.business_id
      JOIN buildings b ON b.id = bs.building_id JOIN plots p ON p.id = b.plot_id
      JOIN building_catalog bc ON bc.type = b.building_type
      LEFT JOIN player_depots pd ON pd.id = COALESCE(
        (SELECT depot_id FROM player_vehicles WHERE id = lt.vehicle_id AND owner_id = lt.owner_id),
        (SELECT id FROM player_depots WHERE owner_id = lt.owner_id ORDER BY built_at LIMIT 1)
      )
      LEFT JOIN plots dp ON dp.id = pd.plot_id
      JOIN resources r ON r.id = lt.resource_id WHERE lt.owner_id = ?
      ORDER BY lt.created_at DESC LIMIT 50`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT r.code, r.name, i.quantity, i.reserved_quantity AS reservedQuantity
      FROM inventories i JOIN resources r ON r.id = i.resource_id WHERE i.user_id = ? ORDER BY r.code`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT bi.business_id AS businessId, r.code, r.name, bi.quantity, bi.reserved_quantity AS reservedQuantity
      FROM business_inventories bi JOIN businesses bs ON bs.id = bi.business_id
      JOIN resources r ON r.id = bi.resource_id WHERE bs.owner_id = ? ORDER BY bi.business_id, r.code`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT pv.id, pv.vehicle_code AS code, vc.name, vc.cargo_capacity AS cargoCapacity, vc.speed_multiplier AS speedMultiplier, pv.status, pv.condition, pv.fuel, vc.fuel_capacity AS fuelCapacity, vc.fuel_type AS fuelType, vc.fuel_per_trip AS fuelPerTrip, pv.purchased_at AS purchasedAt, pv.depot_id AS depotId, pd.plot_id AS depotPlotId, p.plot_number AS depotPlotNumber FROM player_vehicles pv JOIN logistics_vehicle_catalog vc ON vc.code = pv.vehicle_code LEFT JOIN player_depots pd ON pd.id = pv.depot_id LEFT JOIN plots p ON p.id = pd.plot_id WHERE pv.owner_id = ? ORDER BY pv.purchased_at`).bind(ownerId).all(),
    c.env.DB.prepare("SELECT code, name, cargo_capacity AS cargoCapacity, speed_multiplier AS speedMultiplier, purchase_cost AS purchaseCost, fuel_type AS fuelType, fuel_capacity AS fuelCapacity, fuel_per_trip AS fuelPerTrip FROM logistics_vehicle_catalog ORDER BY purchase_cost").all(),
    c.env.DB.prepare(`SELECT rs.id, rs.plot_id AS plotId, rs.level, p.grid_x AS gridX, p.grid_y AS gridY
      FROM road_segments rs JOIN plots p ON p.id = rs.plot_id WHERE rs.owner_id = ? ORDER BY rs.built_at`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT p.id AS plotId, p.plot_number AS plotNumber, p.grid_x AS gridX, p.grid_y AS gridY
      FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id
      LEFT JOIN road_segments rs ON rs.plot_id = p.id
      LEFT JOIN player_depots pd ON pd.plot_id = p.id
      LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id
      WHERE p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL ORDER BY p.plot_number LIMIT 50`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT pd.id, pd.plot_id AS plotId, pd.level, p.grid_x AS gridX, p.grid_y AS gridY, p.plot_number AS plotNumber, pd.built_at AS builtAt FROM player_depots pd JOIN plots p ON p.id = pd.plot_id WHERE pd.owner_id = ? ORDER BY pd.built_at`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT p.id AS plotId, p.plot_number AS plotNumber, p.grid_x AS gridX, p.grid_y AS gridY FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id LEFT JOIN road_segments rs ON rs.plot_id = p.id LEFT JOIN player_depots pd ON pd.plot_id = p.id LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id WHERE p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL ORDER BY p.plot_number LIMIT 50`).bind(ownerId).all(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM player_vehicles WHERE owner_id = ?").bind(ownerId).first<{count:number}>(),
    c.env.DB.prepare(`SELECT ss.id, ss.plot_id AS plotId, CASE WHEN ss.owner_id = ? THEN 1 ELSE 0 END AS isOwn, ss.station_type AS stationType,
      ss.stock, ss.capacity, p.plot_number AS plotNumber, p.grid_x AS gridX, p.grid_y AS gridY
      FROM player_service_stations ss JOIN plots p ON p.id = ss.plot_id
      ORDER BY ss.built_at`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT p.id AS plotId, p.plot_number AS plotNumber, p.grid_x AS gridX, p.grid_y AS gridY
      FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id
      LEFT JOIN road_segments rs ON rs.plot_id = p.id
      LEFT JOIN player_depots pd ON pd.plot_id = p.id
      LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id
      WHERE p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL
      ORDER BY p.plot_number LIMIT 50`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT rw.id, rw.plot_id AS plotId, rw.component_stock AS componentStock, rw.component_capacity AS componentCapacity,
      p.plot_number AS plotNumber, p.grid_x AS gridX, p.grid_y AS gridY, CASE WHEN rw.owner_id = ? THEN 1 ELSE 0 END AS isOwn
      FROM player_repair_workshops rw JOIN plots p ON p.id = rw.plot_id ORDER BY rw.built_at`).bind(ownerId).all(),
    c.env.DB.prepare(`SELECT p.id AS plotId, p.plot_number AS plotNumber, p.grid_x AS gridX, p.grid_y AS gridY FROM plots p
      LEFT JOIN buildings b ON b.plot_id = p.id LEFT JOIN road_segments rs ON rs.plot_id = p.id
      LEFT JOIN player_depots pd ON pd.plot_id = p.id LEFT JOIN player_service_stations ss ON ss.plot_id = p.id
      LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id
      WHERE p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL
      ORDER BY p.plot_number LIMIT 50`).bind(ownerId).all()
  ]);
  const businessList = (businesses.results ?? []).map((business: any) => ({
    ...business, inventory: (localStocks.results ?? []).filter((item: any) => item.businessId === business.id)
  }));
  return c.json({ success: true, data: { businesses: businessList, transfers: transfers.results ?? [],
    centralInventory: central.results ?? [], fleet: fleet.results ?? [], vehicleCatalog: vehicleCatalog.results ?? [], roads: roads.results ?? [], roadBuildSites: roadBuildSites.results ?? [],
    depots: (depots.results ?? []).map((depot: any) => ({ ...depot, parkingCapacity: depotParkingCapacity(depot.level) })),
    depotBuildSites: depotBuildSites.results ?? [], fleetCapacity: 1 + (depots.results ?? []).reduce((sum: number, depot: any) => sum + depotParkingCapacity(depot.level), 0),
    fleetCount: fleetCount?.count ?? 0, serviceStations: (serviceStations.results ?? []).map((station: any) => ({ ...station, isOwn: Boolean(station.isOwn), unitPrice: serviceStationUnitPrice(station.stationType) })), serviceStationBuildSites: serviceStationBuildSites.results ?? [], repairWorkshops: (repairWorkshops.results ?? []).map((workshop: any) => ({ ...workshop, isOwn: Boolean(workshop.isOwn) })), repairWorkshopBuildSites: repairWorkshopBuildSites.results ?? [], serverTime: now }});
});

app.post("/api/v1/logistics/depots", async c => {
  const parsed = z.object({ plotId: z.string().min(1).max(100), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_DEPOT_BUILD" } }, 400);
  const ownerId = c.get("playerId"), now = Date.now(), depotId = crypto.randomUUID(), cost = 5000;
  const previous = await c.env.DB.prepare("SELECT id, plot_id AS plotId FROM player_depots WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{id:string;plotId:string}>();
  if (previous) return previous.plotId === parsed.data.plotId
    ? c.json({ success: true, data: { depotId: previous.id, plotId: previous.plotId, replayed: true }})
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const plot = await c.env.DB.prepare(`SELECT p.id FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id
    LEFT JOIN road_segments rs ON rs.plot_id = p.id LEFT JOIN player_depots pd ON pd.plot_id = p.id LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id
    WHERE p.id = ? AND p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL`)
    .bind(parsed.data.plotId, ownerId).first<{id:string}>();
  if (!plot) return c.json({ success: false, error: { code: "DEPOT_SITE_UNAVAILABLE" } }, 409);
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM road_segments WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_depots WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_service_stations WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_repair_workshops WHERE plot_id = ?)").bind(cost, now, ownerId, cost, plot.id, plot.id, plot.id, plot.id, plot.id),
      .bind(cost, now, ownerId, cost),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'DEPOT_CONSTRUCTION', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, depotId, now),
    c.env.DB.prepare(`INSERT INTO player_depots (id,plot_id,owner_id,level,idempotency_key,built_at,updated_at)
      SELECT ?, ?, ?, 1, ?, ?, ? WHERE changes() = 1`)
      .bind(depotId, plot.id, ownerId, parsed.data.idempotencyKey, now, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS" } }, 409);
  return c.json({ success: true, data: { depotId, plotId: plot.id, cost, level: 1, parkingCapacity: 2 }});
});

app.post("/api/v1/logistics/service-stations", async c => {
  const parsed = z.object({ plotId: z.string().min(1).max(100), stationType: z.enum(["ENERGY","FUEL"]), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_STATION_BUILD" } }, 400);
  const ownerId = c.get("playerId"), now = Date.now(), stationId = crypto.randomUUID(), cost = serviceStationBuildCost();
  const previous = await c.env.DB.prepare("SELECT id, plot_id AS plotId, station_type AS stationType FROM player_service_stations WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{id:string;plotId:string;stationType:string}>();
  if (previous) return previous.plotId === parsed.data.plotId && previous.stationType === parsed.data.stationType
    ? c.json({ success: true, data: { stationId: previous.id, plotId: previous.plotId, stationType: previous.stationType, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const plot = await c.env.DB.prepare(`SELECT p.id FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id
    LEFT JOIN road_segments rs ON rs.plot_id = p.id LEFT JOIN player_depots pd ON pd.plot_id = p.id
    LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id
    WHERE p.id = ? AND p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL`)
    .bind(parsed.data.plotId, ownerId).first<{id:string}>();
  if (!plot) return c.json({ success: false, error: { code: "STATION_SITE_UNAVAILABLE" } }, 409);
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM road_segments WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_depots WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_service_stations WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_repair_workshops WHERE plot_id = ?)").bind(cost, now, ownerId, cost, plot.id, plot.id, plot.id, plot.id, plot.id),
      .bind(cost, now, ownerId, cost),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'SERVICE_STATION_CONSTRUCTION', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, stationId, now),
    c.env.DB.prepare(`INSERT INTO player_service_stations
      (id,plot_id,owner_id,station_type,stock,capacity,idempotency_key,built_at,updated_at)
      SELECT ?, ?, ?, ?, 0, 1000, ?, ?, ? WHERE changes() = 1`)
      .bind(stationId, plot.id, ownerId, parsed.data.stationType, parsed.data.idempotencyKey, now, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS_OR_SITE_CHANGED" } }, 409);
  return c.json({ success: true, data: { stationId, plotId: plot.id, stationType: parsed.data.stationType, cost, stock: 0, capacity: 1000 } });
});

app.post("/api/v1/logistics/service-stations/:id/restock", async c => {
  const parsed = z.object({ amount: z.number().int().min(1).max(1000), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_STATION_RESTOCK" } }, 400);
  const ownerId = c.get("playerId"), stationId = c.req.param("id"), now = Date.now();
  const previous = await c.env.DB.prepare("SELECT station_id AS stationId, amount, cost FROM station_restock_operations WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{stationId:string;amount:number;cost:number}>();
  if (previous) return previous.stationId === stationId && previous.amount === parsed.data.amount
    ? c.json({ success: true, data: { stationId, amount: previous.amount, cost: previous.cost, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const station = await c.env.DB.prepare("SELECT id, station_type AS stationType, stock, capacity FROM player_service_stations WHERE id = ? AND owner_id = ?")
    .bind(stationId, ownerId).first<{id:string;stationType:"ENERGY"|"FUEL";stock:number;capacity:number}>();
  if (!station) return c.json({ success: false, error: { code: "STATION_NOT_FOUND" } }, 404);
  if (station.stock + parsed.data.amount > station.capacity) return c.json({ success: false, error: { code: "STATION_CAPACITY_EXCEEDED", available: station.capacity - station.stock } }, 409);
  const amount = parsed.data.amount, cost = serviceStationRestockCost(station.stationType, amount), operationId = crypto.randomUUID();
  let result;
  if (station.stationType === "ENERGY") {
    result = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE player_service_stations SET stock = stock + ?, updated_at = ?
        WHERE id = ? AND owner_id = ? AND stock = ? AND stock + ? <= capacity
          AND EXISTS (SELECT 1 FROM inventories i JOIN resources r ON r.id = i.resource_id
            WHERE i.user_id = ? AND r.code = 'ENERGY' AND i.quantity - i.reserved_quantity >= ?)`)
        .bind(amount, now, stationId, ownerId, station.stock, amount, ownerId, amount),
      c.env.DB.prepare(`UPDATE inventories SET quantity = quantity - ?
        WHERE user_id = ? AND resource_id = (SELECT id FROM resources WHERE code = 'ENERGY')
          AND quantity - reserved_quantity >= ? AND changes() = 1`).bind(amount, ownerId, amount),
      c.env.DB.prepare(`INSERT INTO station_restock_operations (id,owner_id,station_id,idempotency_key,amount,cost,created_at)
        SELECT ?, ?, ?, ?, ?, 0, ? WHERE changes() = 1`).bind(operationId, ownerId, stationId, parsed.data.idempotencyKey, amount, now)
    ]);
  } else {
    result = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE player_service_stations SET stock = stock + ?, updated_at = ?
        WHERE id = ? AND owner_id = ? AND stock = ? AND stock + ? <= capacity
          AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?)`)
        .bind(amount, now, stationId, ownerId, station.stock, amount, ownerId, cost),
      c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND changes() = 1")
        .bind(cost, now, ownerId, cost),
      c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
        SELECT ?, ?, 'CREDITS', ?, 'STATION_FUEL_RESTOCK', ?, ? WHERE changes() = 1`)
        .bind(crypto.randomUUID(), ownerId, -cost, operationId, now),
      c.env.DB.prepare(`INSERT INTO station_restock_operations (id,owner_id,station_id,idempotency_key,amount,cost,created_at)
        SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`).bind(operationId, ownerId, stationId, parsed.data.idempotencyKey, amount, cost, now)
    ]);
  }
  const ledgerIndex = station.stationType === "ENERGY" ? 2 : 3;
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[ledgerIndex]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: station.stationType === "ENERGY" ? "INSUFFICIENT_ENERGY_OR_CAPACITY" : "INSUFFICIENT_FUNDS_OR_CAPACITY" } }, 409);
  return c.json({ success: true, data: { stationId, amount, cost, stock: station.stock + amount } });
});

app.post("/api/v1/logistics/vehicles/:id/service-refuel", async c => {
  const parsed = z.object({ stationId: z.string().min(1).max(100), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_STATION_SERVICE" } }, 400);
  const customerId = c.get("playerId"), vehicleId = c.req.param("id"), stationId = parsed.data.stationId, now = Date.now();
  const previous = await c.env.DB.prepare("SELECT id, station_id AS stationId, vehicle_id AS vehicleId, amount, total_price AS totalPrice FROM station_service_sales WHERE customer_id = ? AND idempotency_key = ?")
    .bind(customerId, parsed.data.idempotencyKey).first<{id:string;stationId:string;vehicleId:string;amount:number;totalPrice:number}>();
  if (previous) return previous.stationId === stationId && previous.vehicleId === vehicleId
    ? c.json({ success: true, data: { saleId: previous.id, stationId, vehicleId, amount: previous.amount, totalPrice: previous.totalPrice, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const [station, vehicle] = await Promise.all([
    c.env.DB.prepare("SELECT id, owner_id AS ownerId, station_type AS stationType, stock FROM player_service_stations WHERE id = ?").bind(stationId).first<{id:string;ownerId:string;stationType:"ENERGY"|"FUEL";stock:number}>(),
    c.env.DB.prepare(`SELECT pv.id, pv.fuel, pv.status, vc.fuel_capacity AS fuelCapacity, vc.fuel_type AS fuelType
      FROM player_vehicles pv JOIN logistics_vehicle_catalog vc ON vc.code = pv.vehicle_code
      WHERE pv.id = ? AND pv.owner_id = ?`).bind(vehicleId, customerId).first<{id:string;fuel:number;status:string;fuelCapacity:number;fuelType:"ENERGY"|"FUEL"}>()
  ]);
  if (!station) return c.json({ success: false, error: { code: "STATION_NOT_FOUND" } }, 404);
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_NOT_FOUND" } }, 404);
  if (vehicle.status !== "AVAILABLE") return c.json({ success: false, error: { code: "VEHICLE_IN_SERVICE" } }, 409);
  if (vehicle.fuelType !== station.stationType) return c.json({ success: false, error: { code: "STATION_FUEL_TYPE_MISMATCH" } }, 409);
  const amount = Math.min(Math.max(0, vehicle.fuelCapacity - vehicle.fuel), station.stock);
  if (amount <= 0) return c.json({ success: false, error: { code: vehicle.fuel >= vehicle.fuelCapacity ? "VEHICLE_TANK_FULL" : "STATION_OUT_OF_STOCK" } }, 409);
  const unitPrice = serviceStationUnitPrice(station.stationType), totalPrice = amount * unitPrice;
  const ownerPayout = serviceStationOwnerPayout(totalPrice), saleId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE player_service_stations SET stock = stock - ?, updated_at = ?
      WHERE id = ? AND stock >= ? AND station_type = ? AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?)`)
      .bind(amount, now, stationId, amount, station.stationType, customerId, totalPrice),
    c.env.DB.prepare(`UPDATE player_vehicles SET fuel = fuel + ?
      WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND fuel = ? AND fuel + ? <= ? AND changes() = 1`)
      .bind(amount, vehicleId, customerId, vehicle.fuel, amount, vehicle.fuelCapacity),
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND changes() = 1")
      .bind(totalPrice, now, customerId, totalPrice),
    c.env.DB.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1")
      .bind(ownerPayout, now, station.ownerId),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'STATION_SERVICE_PURCHASE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), customerId, -totalPrice, saleId, now),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'STATION_SERVICE_REVENUE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), station.ownerId, ownerPayout, saleId, now),
    c.env.DB.prepare(`INSERT INTO station_service_sales
      (id,customer_id,station_id,station_owner_id,vehicle_id,idempotency_key,fuel_type,amount,unit_price,total_price,owner_payout,created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`)
      .bind(saleId, customerId, stationId, station.ownerId, vehicleId, parsed.data.idempotencyKey, station.stationType, amount, unitPrice, totalPrice, ownerPayout, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[6]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "STATION_STOCK_FUNDS_OR_VEHICLE_CHANGED" } }, 409);
  return c.json({ success: true, data: { saleId, stationId, vehicleId, amount, unitPrice, totalPrice, ownerPayout, fuel: vehicle.fuel + amount, fuelCapacity: vehicle.fuelCapacity } });
});

app.post("/api/v1/logistics/depots/:id/upgrade", async c => {
  const parsed = z.object({ idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_DEPOT_UPGRADE" } }, 400);
  const ownerId = c.get("playerId"), depotId = c.req.param("id"), now = Date.now();
  const previous = await c.env.DB.prepare(`SELECT depot_id AS depotId, from_level AS fromLevel, to_level AS toLevel, cost
    FROM depot_upgrade_operations WHERE owner_id = ? AND idempotency_key = ?`)
    .bind(ownerId, parsed.data.idempotencyKey).first<{depotId:string;fromLevel:number;toLevel:number;cost:number}>();
  if (previous) return previous.depotId === depotId
    ? c.json({ success: true, data: { depotId, level: previous.toLevel, previousLevel: previous.fromLevel, cost: previous.cost, replayed: true }})
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const depot = await c.env.DB.prepare("SELECT id, level FROM player_depots WHERE id = ? AND owner_id = ?")
    .bind(depotId, ownerId).first<{id:string;level:number}>();
  if (!depot) return c.json({ success: false, error: { code: "DEPOT_NOT_FOUND" } }, 404);
  if (depot.level >= 5) return c.json({ success: false, error: { code: "DEPOT_MAX_LEVEL" } }, 409);
  const cost = depotUpgradeCost(depot.level), nextLevel = depot.level + 1, operationId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ?
      AND EXISTS (SELECT 1 FROM player_depots WHERE id = ? AND owner_id = ? AND level = ?)`)
      .bind(cost, now, ownerId, cost, depotId, ownerId, depot.level),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'DEPOT_UPGRADE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, depotId, now),
    c.env.DB.prepare(`UPDATE player_depots SET level = ?, updated_at = ?
      WHERE id = ? AND owner_id = ? AND level = ? AND changes() = 1`)
      .bind(nextLevel, now, depotId, ownerId, depot.level),
    c.env.DB.prepare(`INSERT INTO depot_upgrade_operations (id,owner_id,depot_id,idempotency_key,from_level,to_level,cost,created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`)
      .bind(operationId, ownerId, depotId, parsed.data.idempotencyKey, depot.level, nextLevel, cost, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS_OR_DEPOT_CHANGED" } }, 409);
  return c.json({ success: true, data: { depotId, previousLevel: depot.level, level: nextLevel, cost, parkingCapacity: depotParkingCapacity(nextLevel) }});
});

app.post("/api/v1/logistics/roads", async c => {
  const parsed = z.object({ plotId: z.string().min(1).max(100), idempotencyKey: z.string().uuid() })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_ROAD_BUILD" } }, 400);
  const ownerId = c.get("playerId"), now = Date.now(), roadId = crypto.randomUUID(), cost = 1200;
  const previous = await c.env.DB.prepare("SELECT id, plot_id AS plotId FROM road_segments WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{id:string;plotId:string}>();
  if (previous) return previous.plotId === parsed.data.plotId
    ? c.json({ success: true, data: { roadId: previous.id, plotId: previous.plotId, replayed: true }})
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const plot = await c.env.DB.prepare(`SELECT p.id FROM plots p
    LEFT JOIN buildings b ON b.plot_id = p.id LEFT JOIN road_segments rs ON rs.plot_id = p.id
    LEFT JOIN player_depots pd ON pd.plot_id = p.id LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id
    WHERE p.id = ? AND p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL`)
    .bind(parsed.data.plotId, ownerId).first<{id:string}>();
  if (!plot) return c.json({ success: false, error: { code: "ROAD_SITE_UNAVAILABLE" } }, 409);
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM road_segments WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_depots WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_service_stations WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_repair_workshops WHERE plot_id = ?)").bind(cost, now, ownerId, cost, plot.id, plot.id, plot.id, plot.id, plot.id),
      .bind(cost, now, ownerId, cost),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'ROAD_CONSTRUCTION', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, roadId, now),
    c.env.DB.prepare(`INSERT INTO road_segments (id,plot_id,owner_id,level,idempotency_key,built_at,updated_at)
      SELECT ?, ?, ?, 1, ?, ?, ? WHERE changes() = 1`)
      .bind(roadId, plot.id, ownerId, parsed.data.idempotencyKey, now, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS" } }, 409);
  return c.json({ success: true, data: { roadId, plotId: plot.id, cost, level: 1 }});
});

app.post("/api/v1/logistics/roads/:id/upgrade", async c => {
  const parsed = z.object({ idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_ROAD_UPGRADE" } }, 400);
  const ownerId = c.get("playerId"), roadId = c.req.param("id"), now = Date.now();
  const previous = await c.env.DB.prepare(`SELECT road_id AS roadId, from_level AS fromLevel, to_level AS toLevel, cost
    FROM road_upgrade_operations WHERE owner_id = ? AND idempotency_key = ?`)
    .bind(ownerId, parsed.data.idempotencyKey)
    .first<{roadId:string;fromLevel:number;toLevel:number;cost:number}>();
  if (previous) return previous.roadId === roadId
    ? c.json({ success: true, data: { roadId, level: previous.toLevel, previousLevel: previous.fromLevel, cost: previous.cost, replayed: true }})
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const road = await c.env.DB.prepare("SELECT id, level FROM road_segments WHERE id = ? AND owner_id = ?")
    .bind(roadId, ownerId).first<{id:string;level:number}>();
  if (!road) return c.json({ success: false, error: { code: "ROAD_NOT_FOUND" } }, 404);
  if (road.level >= 5) return c.json({ success: false, error: { code: "ROAD_MAX_LEVEL" } }, 409);
  const cost = roadUpgradeCost(road.level), nextLevel = road.level + 1, operationId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE wallets SET credits = credits - ?, updated_at = ?
      WHERE user_id = ? AND credits >= ?
      AND EXISTS (SELECT 1 FROM road_segments WHERE id = ? AND owner_id = ? AND level = ?)`)
      .bind(cost, now, ownerId, cost, roadId, ownerId, road.level),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'ROAD_UPGRADE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, roadId, now),
    c.env.DB.prepare(`UPDATE road_segments SET level = ?, updated_at = ?
      WHERE id = ? AND owner_id = ? AND level = ? AND changes() = 1`)
      .bind(nextLevel, now, roadId, ownerId, road.level),
    c.env.DB.prepare(`INSERT INTO road_upgrade_operations
      (id,owner_id,road_id,idempotency_key,from_level,to_level,cost,created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`)
      .bind(operationId, ownerId, roadId, parsed.data.idempotencyKey, road.level, nextLevel, cost, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS_OR_ROAD_CHANGED" } }, 409);
  return c.json({ success: true, data: { roadId, previousLevel: road.level, level: nextLevel, cost }});
});

app.post("/api/v1/logistics/repair-workshops", async c => {
  const parsed = z.object({ plotId: z.string().min(1).max(100), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_REPAIR_WORKSHOP_BUILD" } }, 400);
  const ownerId = c.get("playerId"), now = Date.now(), workshopId = crypto.randomUUID(), cost = repairWorkshopBuildCost();
  const previous = await c.env.DB.prepare("SELECT id, plot_id AS plotId FROM player_repair_workshops WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{id:string;plotId:string}>();
  if (previous) return previous.plotId === parsed.data.plotId
    ? c.json({ success: true, data: { workshopId: previous.id, plotId: previous.plotId, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const plot = await c.env.DB.prepare("SELECT p.id FROM plots p LEFT JOIN buildings b ON b.plot_id = p.id LEFT JOIN road_segments rs ON rs.plot_id = p.id LEFT JOIN player_depots pd ON pd.plot_id = p.id LEFT JOIN player_service_stations ss ON ss.plot_id = p.id LEFT JOIN player_repair_workshops rw ON rw.plot_id = p.id WHERE p.id = ? AND p.owner_id = ? AND b.id IS NULL AND rs.id IS NULL AND pd.id IS NULL AND ss.id IS NULL AND rw.id IS NULL")
    .bind(parsed.data.plotId, ownerId).first<{id:string}>();
  if (!plot) return c.json({ success: false, error: { code: "REPAIR_WORKSHOP_SITE_UNAVAILABLE" } }, 409);
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND NOT EXISTS (SELECT 1 FROM buildings WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM road_segments WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_depots WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_service_stations WHERE plot_id = ?) AND NOT EXISTS (SELECT 1 FROM player_repair_workshops WHERE plot_id = ?)").bind(cost, now, ownerId, cost, plot.id, plot.id, plot.id, plot.id, plot.id),
    c.env.DB.prepare("INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at) SELECT ?, ?, 'CREDITS', ?, 'REPAIR_WORKSHOP_CONSTRUCTION', ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), ownerId, -cost, workshopId, now),
    c.env.DB.prepare("INSERT INTO player_repair_workshops (id,plot_id,owner_id,component_stock,component_capacity,idempotency_key,built_at,updated_at) SELECT ?, ?, ?, 0, ?, ?, ?, ? WHERE changes() = 1")
      .bind(workshopId, plot.id, ownerId, repairWorkshopComponentCapacity(), parsed.data.idempotencyKey, now, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_FUNDS_OR_SITE_CHANGED" } }, 409);
  return c.json({ success: true, data: { workshopId, plotId: plot.id, cost, componentStock: 0, componentCapacity: repairWorkshopComponentCapacity() } });
});

app.post("/api/v1/logistics/repair-workshops/:id/restock", async c => {
  const parsed = z.object({ amount: z.number().int().min(1).max(repairWorkshopRestockLimit()), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_REPAIR_WORKSHOP_RESTOCK" } }, 400);
  const ownerId = c.get("playerId"), workshopId = c.req.param("id"), now = Date.now();
  const previous = await c.env.DB.prepare("SELECT workshop_id AS workshopId, amount FROM repair_workshop_restock_operations WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{workshopId:string;amount:number}>();
  if (previous) return previous.workshopId === workshopId && previous.amount === parsed.data.amount
    ? c.json({ success: true, data: { workshopId, amount: previous.amount, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const workshop = await c.env.DB.prepare("SELECT id, component_stock AS componentStock, component_capacity AS componentCapacity FROM player_repair_workshops WHERE id = ? AND owner_id = ?")
    .bind(workshopId, ownerId).first<{id:string;componentStock:number;componentCapacity:number}>();
  if (!workshop) return c.json({ success: false, error: { code: "REPAIR_WORKSHOP_NOT_FOUND" } }, 404);
  const amount = parsed.data.amount;
  if (workshop.componentStock + amount > workshop.componentCapacity) return c.json({ success: false, error: { code: "WORKSHOP_CAPACITY_EXCEEDED", available: workshop.componentCapacity - workshop.componentStock } }, 409);
  const operationId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE player_repair_workshops SET component_stock = component_stock + ?, updated_at = ? WHERE id = ? AND owner_id = ? AND component_stock = ? AND component_stock + ? <= component_capacity AND EXISTS (SELECT 1 FROM inventories i JOIN resources r ON r.id = i.resource_id WHERE i.user_id = ? AND r.code = 'COMPONENTS' AND i.quantity - i.reserved_quantity >= ?)")
      .bind(amount, now, workshopId, ownerId, workshop.componentStock, amount, ownerId, amount),
    c.env.DB.prepare("UPDATE inventories SET quantity = quantity - ? WHERE user_id = ? AND resource_id = (SELECT id FROM resources WHERE code = 'COMPONENTS') AND quantity - reserved_quantity >= ? AND changes() = 1").bind(amount, ownerId, amount),
    c.env.DB.prepare("INSERT INTO repair_workshop_restock_operations (id,owner_id,workshop_id,idempotency_key,amount,created_at) SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1")
      .bind(operationId, ownerId, workshopId, parsed.data.idempotencyKey, amount, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "INSUFFICIENT_COMPONENTS_OR_CAPACITY" } }, 409);
  return c.json({ success: true, data: { workshopId, amount, componentStock: workshop.componentStock + amount } });
});

app.post("/api/v1/logistics/vehicles/:id/service-repair", async c => {
  const parsed = z.object({ workshopId: z.string().min(1).max(100), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_WORKSHOP_SERVICE" } }, 400);
  const customerId = c.get("playerId"), vehicleId = c.req.param("id"), workshopId = parsed.data.workshopId, now = Date.now();
  const previous = await c.env.DB.prepare("SELECT id, workshop_id AS workshopId, vehicle_id AS vehicleId, restored_condition AS restoredCondition, total_price AS totalPrice, owner_payout AS ownerPayout FROM repair_workshop_service_sales WHERE customer_id = ? AND idempotency_key = ?")
    .bind(customerId, parsed.data.idempotencyKey).first<{id:string;workshopId:string;vehicleId:string;restoredCondition:number;totalPrice:number;ownerPayout:number}>();
  if (previous) return previous.workshopId === workshopId && previous.vehicleId === vehicleId
    ? c.json({ success: true, data: { saleId: previous.id, workshopId, vehicleId, restoredCondition: previous.restoredCondition, totalPrice: previous.totalPrice, ownerPayout: previous.ownerPayout, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const [workshop, vehicle] = await Promise.all([
    c.env.DB.prepare("SELECT id, owner_id AS ownerId, component_stock AS componentStock FROM player_repair_workshops WHERE id = ?").bind(workshopId).first<{id:string;ownerId:string;componentStock:number}>(),
    c.env.DB.prepare("SELECT id, condition, status FROM player_vehicles WHERE id = ? AND owner_id = ?").bind(vehicleId, customerId).first<{id:string;condition:number;status:string}>()
  ]);
  if (!workshop) return c.json({ success: false, error: { code: "REPAIR_WORKSHOP_NOT_FOUND" } }, 404);
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_NOT_FOUND" } }, 404);
  if (workshop.ownerId === customerId) return c.json({ success: false, error: { code: "OWNER_SELF_SERVICE_USE_SYSTEM_REPAIR" } }, 409);
  if (vehicle.status !== "AVAILABLE") return c.json({ success: false, error: { code: "VEHICLE_IN_SERVICE" } }, 409);
  const restoredCondition = 100 - vehicle.condition;
  if (restoredCondition <= 0) return c.json({ success: false, error: { code: "VEHICLE_ALREADY_REPAIRED" } }, 409);
  const componentsUsed = repairWorkshopComponentsRequired(restoredCondition), unitPrice = repairWorkshopUnitPrice();
  const totalPrice = restoredCondition * unitPrice, ownerPayout = repairWorkshopOwnerPayout(totalPrice), saleId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE player_repair_workshops SET component_stock = component_stock - ?, updated_at = ? WHERE id = ? AND component_stock >= ? AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?) AND EXISTS (SELECT 1 FROM player_vehicles WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND condition = ?)")
      .bind(componentsUsed, now, workshopId, componentsUsed, customerId, totalPrice, vehicleId, customerId, vehicle.condition),
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND changes() = 1").bind(totalPrice, now, customerId, totalPrice),
    c.env.DB.prepare("UPDATE player_vehicles SET condition = 100 WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND condition = ? AND changes() = 1").bind(vehicleId, customerId, vehicle.condition),
    c.env.DB.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1").bind(ownerPayout, now, workshop.ownerId),
    c.env.DB.prepare("INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at) SELECT ?, ?, 'CREDITS', ?, 'REPAIR_WORKSHOP_PURCHASE', ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), customerId, -totalPrice, saleId, now),
    c.env.DB.prepare("INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at) SELECT ?, ?, 'CREDITS', ?, 'REPAIR_WORKSHOP_REVENUE', ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), workshop.ownerId, ownerPayout, saleId, now),
    c.env.DB.prepare("INSERT INTO repair_workshop_service_sales (id,customer_id,workshop_id,workshop_owner_id,vehicle_id,idempotency_key,components_used,restored_condition,unit_price,total_price,owner_payout,created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1")
      .bind(saleId, customerId, workshopId, workshop.ownerId, vehicleId, parsed.data.idempotencyKey, componentsUsed, restoredCondition, unitPrice, totalPrice, ownerPayout, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[6]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: workshop.componentStock < componentsUsed ? "WORKSHOP_OUT_OF_COMPONENTS" : "INSUFFICIENT_FUNDS_OR_VEHICLE_CHANGED" } }, 409);
  return c.json({ success: true, data: { saleId, workshopId, vehicleId, restoredCondition, componentsUsed, totalPrice, ownerPayout, condition: 100 } });
});

app.post("/api/v1/logistics/vehicles/:id/refuel", async c => {
  const parsed = z.object({ idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_REFUEL_REQUEST" } }, 400);
  const ownerId = c.get("playerId"), vehicleId = c.req.param("id"), now = Date.now();
  const previous = await c.env.DB.prepare("SELECT vehicle_id AS vehicleId, amount, cost, fuel_type AS fuelType FROM vehicle_refuel_operations WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{vehicleId:string;amount:number;cost:number;fuelType:string}>();
  if (previous) return previous.vehicleId === vehicleId
    ? c.json({ success: true, data: { vehicleId, amount: previous.amount, cost: previous.cost, fuelType: previous.fuelType, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const vehicle = await c.env.DB.prepare(`SELECT pv.fuel, pv.status, vc.fuel_capacity AS fuelCapacity, vc.fuel_type AS fuelType
    FROM player_vehicles pv JOIN logistics_vehicle_catalog vc ON vc.code = pv.vehicle_code
    WHERE pv.id = ? AND pv.owner_id = ?`).bind(vehicleId, ownerId)
    .first<{fuel:number;status:string;fuelCapacity:number;fuelType:"ENERGY"|"FUEL"}>();
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_NOT_FOUND" } }, 404);
  if (vehicle.status !== "AVAILABLE") return c.json({ success: false, error: { code: "VEHICLE_IN_SERVICE" } }, 409);
  const amount = Math.max(0, vehicle.fuelCapacity - vehicle.fuel);
  if (amount === 0) return c.json({ success: true, data: { vehicleId, amount: 0, cost: 0, fuel: vehicle.fuel, alreadyFull: true } });
  const cost = vehicleRefuelCost(vehicle.fuelType, amount);
  const operationId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE player_vehicles SET fuel = fuel + ?
      WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND fuel = ?
        AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?)`)
      .bind(amount, vehicleId, ownerId, vehicle.fuel, ownerId, cost),
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND changes() = 1")
      .bind(cost, now, ownerId, cost),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'VEHICLE_REFUEL', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, operationId, now),
    c.env.DB.prepare(`INSERT INTO vehicle_refuel_operations (id,owner_id,vehicle_id,idempotency_key,amount,cost,fuel_type,created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`)
      .bind(operationId, ownerId, vehicleId, parsed.data.idempotencyKey, amount, cost, vehicle.fuelType, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[3]?.meta?.changes ?? 0) !== 1) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(ownerId).first<{credits:number}>();
    return c.json({ success: false, error: { code: wallet && wallet.credits < cost ? "INSUFFICIENT_FUNDS" : "VEHICLE_STATE_CHANGED", amount, cost } }, 409);
  }
  return c.json({ success: true, data: { vehicleId, amount, cost, fuel: vehicle.fuel + amount, fuelCapacity: vehicle.fuelCapacity, fuelType: vehicle.fuelType } });
});

app.post("/api/v1/logistics/vehicles/:id/repair", async c => {
  const parsed = z.object({ idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_REPAIR_REQUEST" } }, 400);
  const ownerId = c.get("playerId"), vehicleId = c.req.param("id"), now = Date.now();
  const previous = await c.env.DB.prepare("SELECT vehicle_id AS vehicleId, cost, restored_condition AS restoredCondition FROM vehicle_service_operations WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{vehicleId:string;cost:number;restoredCondition:number}>();
  if (previous) return previous.vehicleId === vehicleId
    ? c.json({ success: true, data: { vehicleId, cost: previous.cost, condition: previous.restoredCondition, replayed: true } })
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const vehicle = await c.env.DB.prepare("SELECT condition, status FROM player_vehicles WHERE id = ? AND owner_id = ?")
    .bind(vehicleId, ownerId).first<{condition:number;status:string}>();
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_NOT_FOUND" } }, 404);
  if (vehicle.status !== "AVAILABLE") return c.json({ success: false, error: { code: "VEHICLE_IN_SERVICE" } }, 409);
  const cost = vehicleRepairCost(vehicle.condition);
  if (cost <= 0) return c.json({ success: true, data: { vehicleId, cost: 0, condition: 100, alreadyServiced: true } });
  const operationId = crypto.randomUUID();
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE wallets SET credits = credits - ?, updated_at = ?
      WHERE user_id = ? AND credits >= ? AND EXISTS (
        SELECT 1 FROM player_vehicles WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND condition = ?
      )`).bind(cost, now, ownerId, cost, vehicleId, ownerId, vehicle.condition),
    c.env.DB.prepare(`UPDATE player_vehicles SET condition = 100
      WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND condition = ? AND changes() = 1`)
      .bind(vehicleId, ownerId, vehicle.condition),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'VEHICLE_REPAIR', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -cost, operationId, now),
    c.env.DB.prepare(`INSERT INTO vehicle_service_operations
      (id,owner_id,vehicle_id,idempotency_key,previous_condition,restored_condition,cost,created_at)
      SELECT ?, ?, ?, ?, ?, 100, ?, ? WHERE changes() = 1`)
      .bind(operationId, ownerId, vehicleId, parsed.data.idempotencyKey, vehicle.condition, cost, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[1]?.meta?.changes ?? 0) !== 1 || (result[3]?.meta?.changes ?? 0) !== 1) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(ownerId).first<{credits:number}>();
    return c.json({ success: false, error: { code: wallet && wallet.credits < cost ? "INSUFFICIENT_FUNDS" : "VEHICLE_STATE_CHANGED" } }, 409);
  }
  return c.json({ success: true, data: { vehicleId, cost, condition: 100 } });
});

app.post("/api/v1/logistics/vehicles/:id/assign", async c => {
  const parsed = z.object({ depotId: z.string().min(1).max(100) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_DEPOT_ASSIGNMENT" } }, 400);
  const ownerId = c.get("playerId"), vehicleId = c.req.param("id"), depotId = parsed.data.depotId;
  const depot = await c.env.DB.prepare("SELECT id, level FROM player_depots WHERE id = ? AND owner_id = ?")
    .bind(depotId, ownerId).first<{id:string;level:number}>();
  if (!depot) return c.json({ success: false, error: { code: "DEPOT_NOT_FOUND" } }, 404);
  const vehicle = await c.env.DB.prepare("SELECT id, status, depot_id AS depotId FROM player_vehicles WHERE id = ? AND owner_id = ?")
    .bind(vehicleId, ownerId).first<{id:string;status:string;depotId:string|null}>();
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_NOT_FOUND" } }, 404);
  if (vehicle.status !== "AVAILABLE") return c.json({ success: false, error: { code: "VEHICLE_IN_SERVICE" } }, 409);
  if (vehicle.depotId === depotId) return c.json({ success: true, data: { vehicleId, depotId, replayed: true } });
  const result = await c.env.DB.prepare(`UPDATE player_vehicles SET depot_id = ?
    WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE'
      AND EXISTS (SELECT 1 FROM player_depots WHERE id = ? AND owner_id = ?)
      AND (SELECT COUNT(*) FROM player_vehicles WHERE depot_id = ? AND id <> ?) <
          (SELECT level * 2 FROM player_depots WHERE id = ? AND owner_id = ?)`)
    .bind(depotId, vehicleId, ownerId, depotId, ownerId, depotId, vehicleId, depotId, ownerId).run();
  if ((result.meta?.changes ?? 0) !== 1) {
    const occupied = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM player_vehicles WHERE depot_id = ?").bind(depotId).first<{count:number}>();
    return c.json({ success: false, error: { code: (occupied?.count ?? 0) >= depotParkingCapacity(depot.level) ? "DEPOT_PARKING_FULL" : "VEHICLE_IN_SERVICE_OR_CHANGED" } }, 409);
  }
  return c.json({ success: true, data: { vehicleId, depotId, parkingUsed: (await c.env.DB.prepare("SELECT COUNT(*) AS count FROM player_vehicles WHERE depot_id = ?").bind(depotId).first<{count:number}>())?.count ?? 0, parkingCapacity: depotParkingCapacity(depot.level) }});
});

app.post("/api/v1/logistics/vehicles", async c => {
  const parsed = z.object({ vehicleCode: z.enum(["DRONE","VAN","TRUCK"]), idempotencyKey: z.string().uuid() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_VEHICLE_PURCHASE" } }, 400);
  const ownerId = c.get("playerId"), now = Date.now(), id = crypto.randomUUID();
  const previous = await c.env.DB.prepare("SELECT id, vehicle_code AS vehicleCode FROM player_vehicles WHERE owner_id = ? AND idempotency_key = ?")
    .bind(ownerId, parsed.data.idempotencyKey).first<{id:string;vehicleCode:string}>();
  if (previous) return previous.vehicleCode === parsed.data.vehicleCode
    ? c.json({ success: true, data: { vehicleId: previous.id, vehicleCode: previous.vehicleCode, replayed: true }})
    : c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
  const vehicle = await c.env.DB.prepare("SELECT code, purchase_cost AS purchaseCost FROM logistics_vehicle_catalog WHERE code = ?")
    .bind(parsed.data.vehicleCode).first<{code:string;purchaseCost:number}>();
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_NOT_FOUND" } }, 404);
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ?
      AND (SELECT COUNT(*) FROM player_vehicles WHERE owner_id = ?) < (1 + COALESCE((SELECT SUM(level * 2) FROM player_depots WHERE owner_id = ?), 0))`)
      .bind(vehicle.purchaseCost, now, ownerId, vehicle.purchaseCost, ownerId, ownerId),
    c.env.DB.prepare("INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at) SELECT ?, ?, 'CREDITS', ?, 'VEHICLE_PURCHASE', ?, ? WHERE changes() = 1")
      .bind(crypto.randomUUID(), ownerId, -vehicle.purchaseCost, id, now),
    c.env.DB.prepare("INSERT INTO player_vehicles (id,owner_id,vehicle_code,idempotency_key,status,purchased_at,fuel) SELECT ?, ?, ?, ?, ?, ?, (SELECT fuel_capacity FROM logistics_vehicle_catalog WHERE code = ?) WHERE changes() = 1")
       .bind(id, ownerId, vehicle.code, parsed.data.idempotencyKey, "AVAILABLE", now, vehicle.code)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[2]?.meta?.changes ?? 0) !== 1) {
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM player_vehicles WHERE owner_id = ?").bind(ownerId).first<{count:number}>();
    const slots = await c.env.DB.prepare("SELECT 1 + COALESCE(SUM(level * 2), 0) AS capacity FROM player_depots WHERE owner_id = ?").bind(ownerId).first<{capacity:number}>();
    return c.json({ success: false, error: { code: (count?.count ?? 0) >= (slots?.capacity ?? 1) ? "VEHICLE_PARKING_FULL" : "INSUFFICIENT_FUNDS" } }, 409);
  }
  return c.json({ success: true, data: { vehicleId: id, vehicleCode: vehicle.code, purchaseCost: vehicle.purchaseCost }});
});

app.post("/api/v1/logistics/transfers", async c => {
  const parsed = z.object({
    businessId: z.string().min(1).max(100),
    vehicleId: z.string().min(1).max(100),
    resourceCode: z.string().min(1).max(40),
    quantity: z.number().int().min(1).max(100000),
    direction: z.enum(["TO_BUSINESS","TO_CENTRAL"]),
    idempotencyKey: z.string().uuid()
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_LOGISTICS_TRANSFER" } }, 400);
  const ownerId = c.get("playerId"), now = Date.now();
  const previous = await c.env.DB.prepare(`SELECT id, business_id AS businessId, vehicle_id AS vehicleId, resource_id AS resourceId, direction, quantity, fee, status, departure_at AS departureAt, arrives_at AS arrivesAt FROM logistics_transfers WHERE owner_id = ? AND idempotency_key = ?`)
    .bind(ownerId, parsed.data.idempotencyKey).first<{id:string;businessId:string;vehicleId:string|null;resourceId:string;direction:string;quantity:number;fee:number;status:string;departureAt:number;arrivesAt:number}>();
  if (previous) {
    const resource = await c.env.DB.prepare("SELECT id FROM resources WHERE code = ?").bind(parsed.data.resourceCode).first<{id:string}>();
    if (previous.businessId !== parsed.data.businessId || previous.vehicleId !== parsed.data.vehicleId || previous.resourceId !== resource?.id || previous.direction !== parsed.data.direction || previous.quantity !== parsed.data.quantity)
      return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    return c.json({ success: true, data: { transferId: previous.id, quantity: previous.quantity, fee: previous.fee,
      travelSeconds: Math.max(0, Math.ceil((previous.arrivesAt - previous.departureAt) / 1000)),
      arrivesAt: previous.arrivesAt, status: previous.status, replayed: true }});
  }
  await settleLogisticsTransfers(c.env.DB, ownerId, now);
  const business = await c.env.DB.prepare(`SELECT bs.id, b.level, b.state FROM businesses bs
    JOIN buildings b ON b.id = bs.building_id WHERE bs.id = ? AND bs.owner_id = ?`)
    .bind(parsed.data.businessId, ownerId).first<{id:string;level:number;state:string}>();
  if (!business) return c.json({ success: false, error: { code: "BUSINESS_NOT_FOUND" } }, 404);
  if (business.state !== "ACTIVE") return c.json({ success: false, error: { code: "BUILDING_INACTIVE" } }, 409);
  const resource = await c.env.DB.prepare("SELECT id FROM resources WHERE code = ?")
    .bind(parsed.data.resourceCode).first<{id:string}>();
  if (!resource) return c.json({ success: false, error: { code: "RESOURCE_NOT_FOUND" } }, 404);
  const { quantity, direction } = parsed.data;
  const vehicle = await c.env.DB.prepare("SELECT pv.id, pv.depot_id AS depotId, pv.condition, pv.fuel, vc.fuel_per_trip AS fuelPerTrip, vc.cargo_capacity AS cargoCapacity, vc.speed_multiplier AS speedMultiplier FROM player_vehicles pv JOIN logistics_vehicle_catalog vc ON vc.code = pv.vehicle_code WHERE pv.id = ? AND pv.owner_id = ? AND pv.status = ?")
    .bind(parsed.data.vehicleId, ownerId, "AVAILABLE").first<{id:string;depotId:string|null;condition:number;fuel:number;fuelPerTrip:number;cargoCapacity:number;speedMultiplier:number}>();
  if (!vehicle) return c.json({ success: false, error: { code: "VEHICLE_UNAVAILABLE" } }, 409);
  if (vehicle.condition <= 0) return c.json({ success: false, error: { code: "VEHICLE_NEEDS_REPAIR" } }, 409);
  if (vehicle.fuel < vehicle.fuelPerTrip) return c.json({ success: false, error: { code: "VEHICLE_NEEDS_REFUEL", fuel: vehicle.fuel, required: vehicle.fuelPerTrip } }, 409);
  if (quantity > vehicle.cargoCapacity) return c.json({ success: false, error: { code: "VEHICLE_CAPACITY_EXCEEDED", capacity: vehicle.cargoCapacity } }, 409);
  const routeRoads = await c.env.DB.prepare(`SELECT p.grid_x AS gridX, p.grid_y AS gridY, rs.level
    FROM road_segments rs JOIN plots p ON p.id = rs.plot_id WHERE rs.owner_id = ?`)
    .bind(ownerId).all<{gridX:number;gridY:number;level:number}>();
  const destination = await c.env.DB.prepare(`SELECT p.grid_x AS gridX, p.grid_y AS gridY
    FROM businesses bs JOIN buildings b ON b.id = bs.building_id JOIN plots p ON p.id = b.plot_id
    WHERE bs.id = ? AND bs.owner_id = ?`).bind(business.id, ownerId).first<{gridX:number;gridY:number}>();
  const depotOrigin = vehicle.depotId
    ? await c.env.DB.prepare(`SELECT p.grid_x AS gridX, p.grid_y AS gridY FROM player_depots pd JOIN plots p ON p.id = pd.plot_id WHERE pd.id = ? AND pd.owner_id = ?`).bind(vehicle.depotId, ownerId).first<{gridX:number;gridY:number}>()
    : await c.env.DB.prepare(`SELECT p.grid_x AS gridX, p.grid_y AS gridY FROM player_depots pd
        JOIN plots p ON p.id = pd.plot_id WHERE pd.owner_id = ? ORDER BY pd.built_at LIMIT 1`)
        .bind(ownerId).first<{gridX:number;gridY:number}>();
  const roadEffects = roadInfrastructureEffects(destination?.gridX ?? 10, destination?.gridY ?? 5, routeRoads.results ?? [], depotOrigin?.gridX ?? 10, depotOrigin?.gridY ?? 0);
  const fee = Math.max(1, logisticsFee(quantity) - roadEffects.feeDiscount);
  const travelSeconds = logisticsTravelSeconds(quantity, vehicle.speedMultiplier * vehicleConditionSpeedFactor(vehicle.condition) * roadEffects.speedMultiplier);
  const arrivesAt = now + travelSeconds * 1000;
  const id = crypto.randomUUID();
  const sourceUpdate = direction === "TO_BUSINESS"
    ? c.env.DB.prepare(`UPDATE inventories SET quantity = quantity - ?
        WHERE user_id = ? AND resource_id = ? AND quantity - reserved_quantity >= ?
          AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?) AND changes() = 1`)
      .bind(quantity, ownerId, resource.id, quantity, ownerId, fee)
    : c.env.DB.prepare(`UPDATE business_inventories SET quantity = quantity - ?
        WHERE business_id = ? AND resource_id = ? AND quantity - reserved_quantity >= ?
          AND EXISTS (SELECT 1 FROM wallets WHERE user_id = ? AND credits >= ?) AND changes() = 1`)
      .bind(quantity, business.id, resource.id, quantity, ownerId, fee);
  const result = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE player_vehicles SET status = 'IN_SERVICE' WHERE id = ? AND owner_id = ? AND status = 'AVAILABLE' AND EXISTS (SELECT 1 FROM logistics_vehicle_catalog WHERE code = vehicle_code AND cargo_capacity >= ?)")
      .bind(vehicle.id, ownerId, quantity),
    c.env.DB.prepare("UPDATE player_vehicles SET fuel = fuel - ? WHERE id = ? AND owner_id = ? AND status = 'IN_SERVICE' AND fuel >= ? AND changes() = 1")
      .bind(vehicle.fuelPerTrip, vehicle.id, ownerId, vehicle.fuelPerTrip),
    sourceUpdate,
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND changes() = 1 AND credits >= ?")
      .bind(fee, now, ownerId, fee),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'LOGISTICS_FEE', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), ownerId, -fee, id, now),
    c.env.DB.prepare(`INSERT INTO logistics_transfers
      (id,owner_id,idempotency_key,business_id,resource_id,vehicle_id,direction,quantity,fee,status,departure_at,arrives_at,created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IN_TRANSIT', ?, ?, ? WHERE changes() = 1`)
      .bind(id, ownerId, parsed.data.idempotencyKey, business.id, resource.id, vehicle.id, direction, quantity, fee, now, arrivesAt, now),
    c.env.DB.prepare(`INSERT INTO vehicle_fuel_operations (id,transfer_id,vehicle_id,amount,created_at)
      SELECT ?, ?, ?, ?, ? WHERE changes() = 1 ON CONFLICT(transfer_id) DO NOTHING`)
      .bind(crypto.randomUUID(), id, vehicle.id, vehicle.fuelPerTrip, now),
    c.env.DB.prepare("UPDATE player_vehicles SET status = 'AVAILABLE' WHERE id = ? AND owner_id = ? AND status = 'IN_SERVICE' AND NOT EXISTS (SELECT 1 FROM logistics_transfers WHERE id = ?)")
      .bind(vehicle.id, ownerId, id)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[1]?.meta?.changes ?? 0) !== 1 ||
      (result[2]?.meta?.changes ?? 0) !== 1 || (result[5]?.meta?.changes ?? 0) !== 1) {
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(ownerId).first<{credits:number}>();
    const code = wallet && wallet.credits < fee ? "INSUFFICIENT_FUNDS"
      : (result[0]?.meta?.changes ?? 0) !== 1 ? "VEHICLE_UNAVAILABLE"
      : (result[1]?.meta?.changes ?? 0) !== 1 ? "VEHICLE_NEEDS_REFUEL"
      : direction === "TO_BUSINESS" ? "INSUFFICIENT_CENTRAL_STOCK" : "INSUFFICIENT_BUSINESS_STOCK";
    return c.json({ success: false, error: { code } }, 409);
  }
  return c.json({ success: true, data: { transferId: id, vehicleId: vehicle.id, quantity, fee, travelSeconds, arrivesAt, status: "IN_TRANSIT", roadCount: roadEffects.roadCount, roadSpeedBonus: Math.round((roadEffects.speedMultiplier - 1) * 100) }});
});

app.post("/api/v1/production/jobs/:id/collect", async c => {
  const playerId = c.get("playerId"), id = c.req.param("id"), now = Date.now();
  const job = await c.env.DB.prepare(`SELECT pj.id, pj.business_id AS businessId, pj.status, pj.completes_at AS completesAt,
    bs.owner_id AS ownerId, pr.output_resource_id AS outputResourceId, pr.output_quantity AS outputQuantity,
    output.code AS outputCode
    FROM production_jobs pj JOIN businesses bs ON bs.id = pj.business_id
    JOIN production_recipes pr ON pr.id = pj.recipe_id
    JOIN resources output ON output.id = pr.output_resource_id
    WHERE pj.id = ? AND bs.owner_id = ?`).bind(id, playerId)
    .first<{id:string;businessId:string;status:string;completesAt:number;ownerId:string;outputResourceId:string;outputQuantity:number;outputCode:string}>();
  if (!job) return c.json({ success: false, error: { code: "PRODUCTION_JOB_NOT_FOUND" } }, 404);
  if (job.status !== "RUNNING" || job.completesAt > now)
    return c.json({ success: false, error: { code: job.status !== "RUNNING" ? "PRODUCTION_ALREADY_COLLECTED" : "PRODUCTION_NOT_READY" } }, 409);
  const businessLevel = await c.env.DB.prepare(`SELECT b.level FROM businesses bs JOIN buildings b ON b.id = bs.building_id
    WHERE bs.id = ? AND bs.owner_id = ?`).bind(job.businessId, playerId).first<{level:number}>();
  const businessCapacity = businessStorageCapacity(businessLevel?.level ?? 1);
  const businessUsed = await c.env.DB.prepare("SELECT COALESCE(SUM(quantity),0) AS used FROM business_inventories WHERE business_id = ?")
    .bind(job.businessId).first<{used:number}>();
  if ((businessUsed?.used ?? 0) + job.outputQuantity > businessCapacity)
    return c.json({ success: false, error: { code: "BUSINESS_STORAGE_FULL" } }, 409);
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE production_jobs SET status = 'COMPLETED'
      WHERE id = ? AND status = 'RUNNING' AND completes_at <= ?
        AND (SELECT COALESCE(SUM(quantity), 0) FROM business_inventories WHERE business_id = ?) + ?
          <= (SELECT 500 + (level - 1) * 250 FROM buildings WHERE id = (SELECT building_id FROM businesses WHERE id = ?))`)
      .bind(id, now, job.businessId, job.outputQuantity, job.businessId),
    c.env.DB.prepare(`INSERT INTO business_inventories (business_id,resource_id,quantity,reserved_quantity)
      SELECT ?, ?, ?, 0 WHERE changes() = 1
      ON CONFLICT(business_id,resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
      .bind(job.businessId, job.outputResourceId, job.outputQuantity)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "PRODUCTION_COLLECT_CONFLICT" } }, 409);
  return c.json({ success: true, data: { jobId: id, outputCode: job.outputCode, quantity: job.outputQuantity } });
});


const CONTRACT_FEE_BPS = 200;
const CONTRACT_MAX_PRICE = 10_000_000;
const CONTRACT_MAX_QUANTITY = 100_000;
const CONTRACT_MAX_VALUE = 1_000_000_000;
const CONTRACT_MAX_DURATION_DAYS = 7;

type PlayerContractRow = {
  id: string; buyer_id: string; seller_id: string | null; resource_id: string;
  quantity: number; unit_price: number; total_escrow: number; status: string;
  expires_at: number; created_at: number; accepted_at: number | null; completed_at: number | null;
};

async function expireOpenPlayerContracts(db: D1Database, now: number) {
  const expired = await db.prepare(`SELECT id, buyer_id FROM player_contracts
    WHERE status = 'OPEN' AND expires_at <= ? LIMIT 50`).bind(now).all<{id:string;buyer_id:string}>();
  for (const contract of expired.results ?? []) {
    await db.batch([
      db.prepare(`UPDATE player_contracts SET status = 'EXPIRED' WHERE id = ? AND status = 'OPEN' AND expires_at <= ? AND EXISTS (SELECT 1 FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE')`)
        .bind(contract.id, now, contract.buyer_id, contract.id),
      db.prepare(`UPDATE wallets SET credits = credits +
        COALESCE((SELECT amount FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE'), 0),
        updated_at = ? WHERE user_id = ? AND changes() = 1`)
        .bind(contract.buyer_id, contract.id, now, contract.buyer_id),
      db.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
        SELECT ?, ?, 'CREDITS', amount, 'CONTRACT_EXPIRY_REFUND', ?, ?
        FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT'
          AND reference_id = ? AND status = 'ACTIVE' AND amount > 0 AND changes() = 1`)
        .bind(crypto.randomUUID(), contract.buyer_id, contract.id, now, contract.buyer_id, contract.id),
      db.prepare("UPDATE escrows SET status = 'RELEASED', amount = 0 WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE' AND EXISTS (SELECT 1 FROM player_contracts WHERE id = ? AND status = 'EXPIRED')")
        .bind(contract.buyer_id, contract.id, contract.id)
    ]);
  }
}

app.get("/api/v1/contracts", async c => {
  const playerId = c.get("playerId"), now = Date.now();
  const code = c.req.query("resource");
  await expireOpenPlayerContracts(c.env.DB, now);
  const [available, mine, inventory, wallet] = await Promise.all([
    c.env.DB.prepare(`SELECT pc.id, pc.quantity, pc.unit_price AS unitPrice, pc.total_escrow AS totalEscrow,
      pc.expires_at AS expiresAt, pc.created_at AS createdAt, u.display_name AS buyerName,
      r.code AS resourceCode, r.name AS resourceName
      FROM player_contracts pc JOIN users u ON u.id = pc.buyer_id
      JOIN resources r ON r.id = pc.resource_id
      WHERE pc.status = 'OPEN' AND pc.buyer_id != ? AND pc.expires_at > ?
        AND (? IS NULL OR r.code = ?)
      ORDER BY pc.created_at ASC LIMIT 40`).bind(playerId, now, code ?? null, code ?? null).all(),
    c.env.DB.prepare(`SELECT pc.id, pc.quantity, pc.unit_price AS unitPrice, pc.total_escrow AS totalEscrow,
      pc.status, pc.expires_at AS expiresAt, pc.created_at AS createdAt,
      pc.accepted_at AS acceptedAt, pc.completed_at AS completedAt,
      r.code AS resourceCode, r.name AS resourceName,
      buyer.display_name AS buyerName, seller.display_name AS sellerName,
      CASE WHEN pc.buyer_id = ? THEN 'BUYER' ELSE 'SELLER' END AS myRole
      FROM player_contracts pc JOIN resources r ON r.id = pc.resource_id
      JOIN users buyer ON buyer.id = pc.buyer_id LEFT JOIN users seller ON seller.id = pc.seller_id
      WHERE (pc.buyer_id = ? OR pc.seller_id = ?) AND pc.status IN ('OPEN','ACCEPTED')
      ORDER BY pc.created_at DESC LIMIT 40`).bind(playerId, playerId, playerId).all(),
    c.env.DB.prepare(`SELECT r.code AS resourceCode, i.quantity, i.reserved_quantity AS reservedQuantity
      FROM inventories i JOIN resources r ON r.id = i.resource_id WHERE i.user_id = ?`).bind(playerId).all(),
    c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>()
  ]);
  return c.json({ success: true, data: {
    available: available.results ?? [], mine: mine.results ?? [],
    inventory: inventory.results ?? [], balance: wallet?.credits ?? 0,
    feeBps: CONTRACT_FEE_BPS
  }});
});

app.post("/api/v1/contracts", async c => {
  const parsed = z.object({
    resourceCode: z.string().min(2).max(32),
    unitPrice: z.number().int().positive().max(CONTRACT_MAX_PRICE),
    quantity: z.number().int().positive().max(CONTRACT_MAX_QUANTITY),
    durationDays: z.number().int().min(1).max(CONTRACT_MAX_DURATION_DAYS).default(3)
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_CONTRACT" } }, 400);
  const key = c.req.header("Idempotency-Key");
  if (!key || key.length < 8 || key.length > 128) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REQUIRED" } }, 400);
  const playerId = c.get("playerId"), now = Date.now(), id = crypto.randomUUID();
  const { resourceCode, unitPrice, quantity, durationDays } = parsed.data;
  const total = unitPrice * quantity;
  if (!Number.isSafeInteger(total) || total > CONTRACT_MAX_VALUE) return c.json({ success: false, error: { code: "CONTRACT_VALUE_TOO_LARGE" } }, 400);
  const previous = await c.env.DB.prepare("SELECT action, result_json FROM idempotency_keys WHERE user_id = ? AND key = ?")
    .bind(playerId, key).first<{action:string;result_json:string|null}>();
  if (previous) {
    if (previous.action !== "CONTRACT_CREATE") return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    if (!previous.result_json) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_IN_PROGRESS" } }, 409);
    const replay = JSON.parse(previous.result_json);
    const item = replay.data?.contract;
    if (!item || item.resourceCode !== resourceCode || item.unitPrice !== unitPrice || item.quantity !== quantity || item.durationDays !== durationDays)
      return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    return c.json(replay);
  }
  const resource = await c.env.DB.prepare("SELECT id FROM resources WHERE code = ?").bind(resourceCode).first<{id:string}>();
  if (!resource) return c.json({ success: false, error: { code: "RESOURCE_NOT_FOUND" } }, 404);
  const expiresAt = now + durationDays * 24 * 60 * 60 * 1000;
  const result = await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO idempotency_keys (user_id,key,action,result_json,created_at) VALUES (?,?,'CONTRACT_CREATE',NULL,?)")
      .bind(playerId, key, now),
    c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND changes() = 1")
      .bind(total, now, playerId, total),
    c.env.DB.prepare(`INSERT INTO player_contracts
      (id,buyer_id,resource_id,quantity,unit_price,total_escrow,status,expires_at,created_at)
      SELECT ?, ?, ?, ?, ?, ?, 'OPEN', ?, ? WHERE changes() = 1`)
      .bind(id, playerId, resource.id, quantity, unitPrice, total, expiresAt, now),
    c.env.DB.prepare(`INSERT INTO escrows (id,user_id,currency,amount,reference_type,reference_id,status,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'PLAYER_CONTRACT', ?, 'ACTIVE', ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), playerId, total, id, now),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'CONTRACT_ESCROW', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), playerId, -total, id, now)
  ]);
  const created = (result[0]?.meta?.changes ?? 0) === 1 && (result[2]?.meta?.changes ?? 0) === 1 && (result[3]?.meta?.changes ?? 0) === 1;
  if (!created) {
    if ((result[0]?.meta?.changes ?? 0) === 1) {
      await c.env.DB.prepare("DELETE FROM idempotency_keys WHERE user_id = ? AND key = ? AND action = 'CONTRACT_CREATE' AND result_json IS NULL AND created_at = ? AND NOT EXISTS (SELECT 1 FROM player_contracts WHERE id = ?)")
        .bind(playerId, key, now, id).run();
    }
    const replay = await c.env.DB.prepare("SELECT action,result_json FROM idempotency_keys WHERE user_id = ? AND key = ?")
      .bind(playerId, key).first<{action:string;result_json:string|null}>();
    if (replay) return c.json({ success: false, error: { code: replay.action === "CONTRACT_CREATE" ? "IDEMPOTENCY_KEY_IN_PROGRESS" : "IDEMPOTENCY_KEY_REUSED" } }, 409);
    const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
    return c.json({ success: false, error: { code: wallet && wallet.credits < total ? "INSUFFICIENT_FUNDS" : "CONTRACT_CREATE_FAILED" } }, 409);
  }
  const contract = { id, resourceCode, quantity, unitPrice, totalEscrow: total, durationDays, expiresAt, status: "OPEN" };
  const response = { success: true, data: { contract } };
  await c.env.DB.prepare("UPDATE idempotency_keys SET result_json = ? WHERE user_id = ? AND key = ? AND action = 'CONTRACT_CREATE' AND result_json IS NULL")
    .bind(JSON.stringify(response), playerId, key).run();
  return c.json(response);
});

app.post("/api/v1/contracts/:id/accept", async c => {
  const playerId = c.get("playerId"), id = c.req.param("id"), now = Date.now();
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE player_contracts SET seller_id = ?, status = 'ACCEPTED', accepted_at = ?
      WHERE id = ? AND status = 'OPEN' AND buyer_id != ? AND expires_at > ?
      AND EXISTS (SELECT 1 FROM inventories i WHERE i.user_id = ? AND i.resource_id = player_contracts.resource_id
        AND i.quantity - i.reserved_quantity >= player_contracts.quantity)`)
      .bind(playerId, now, id, playerId, now, playerId),
    c.env.DB.prepare(`UPDATE inventories SET reserved_quantity = reserved_quantity +
      (SELECT quantity FROM player_contracts WHERE id = ?)
      WHERE user_id = ? AND resource_id = (SELECT resource_id FROM player_contracts WHERE id = ?)
        AND quantity - reserved_quantity >= (SELECT quantity FROM player_contracts WHERE id = ?)
        AND changes() = 1`)
      .bind(id, playerId, id, id)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[1]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "CONTRACT_NOT_ACCEPTABLE_OR_STOCK_LOW" } }, 409);
  return c.json({ success: true, data: { contractId: id, status: "ACCEPTED" } });
});

app.post("/api/v1/contracts/:id/deliver", async c => {
  const playerId = c.get("playerId"), id = c.req.param("id"), now = Date.now();
  const contract = await c.env.DB.prepare("SELECT * FROM player_contracts WHERE id = ? AND seller_id = ? AND status = 'ACCEPTED'")
    .bind(id, playerId).first<PlayerContractRow>();
  if (!contract) return c.json({ success: false, error: { code: "CONTRACT_NOT_DELIVERABLE" } }, 409);
  const buyerWarehouse = await c.env.DB.prepare(`SELECT
    (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE user_id = ?) AS used,
    COALESCE((SELECT 1000 + (level - 1) * 500 FROM player_warehouses WHERE user_id = ?), 1000) AS capacity`)
    .bind(contract.buyer_id, contract.buyer_id).first<{used:number;capacity:number}>();
  if (buyerWarehouse && buyerWarehouse.used + contract.quantity > buyerWarehouse.capacity)
    return c.json({ success: false, error: { code: "BUYER_WAREHOUSE_FULL" } }, 409);
  const gross = contract.total_escrow;
  const fee = Math.floor(gross * CONTRACT_FEE_BPS / 10_000);
  const payout = gross - fee;
  const result = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE player_contracts SET status = 'COMPLETED', completed_at = ?
      WHERE id = ? AND seller_id = ? AND status = 'ACCEPTED'
      AND EXISTS (SELECT 1 FROM inventories i WHERE i.user_id = ? AND i.resource_id = player_contracts.resource_id
        AND i.quantity >= player_contracts.quantity AND i.reserved_quantity >= player_contracts.quantity)
      AND EXISTS (SELECT 1 FROM escrows e WHERE e.user_id = player_contracts.buyer_id
        AND e.reference_type = 'PLAYER_CONTRACT' AND e.reference_id = player_contracts.id
        AND e.status = 'ACTIVE' AND e.amount >= player_contracts.total_escrow)
      AND (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE user_id = player_contracts.buyer_id)
        + player_contracts.quantity <= COALESCE((SELECT 1000 + (level - 1) * 500
          FROM player_warehouses WHERE user_id = player_contracts.buyer_id), 1000)`)
      .bind(now, id, playerId, playerId),
    c.env.DB.prepare(`UPDATE inventories SET quantity = quantity - ?, reserved_quantity = reserved_quantity - ?
      WHERE user_id = ? AND resource_id = ? AND quantity >= ? AND reserved_quantity >= ? AND changes() = 1`)
      .bind(contract.quantity, contract.quantity, playerId, contract.resource_id, contract.quantity, contract.quantity),
    c.env.DB.prepare(`INSERT INTO inventories (user_id,resource_id,quantity,reserved_quantity)
      SELECT ?, ?, ?, 0 WHERE changes() = 1
      ON CONFLICT(user_id,resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
      .bind(contract.buyer_id, contract.resource_id, contract.quantity),
    c.env.DB.prepare(`UPDATE escrows SET status = 'CAPTURED', amount = 0
      WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ?
        AND status = 'ACTIVE' AND amount >= ? AND changes() = 1`)
      .bind(contract.buyer_id, id, gross),
    c.env.DB.prepare("UPDATE wallets SET credits = credits + ?, updated_at = ? WHERE user_id = ? AND changes() = 1")
      .bind(payout, now, playerId),
    c.env.DB.prepare("UPDATE city_treasury SET credits = credits + ?, updated_at = ? WHERE id = 1 AND changes() = 1")
      .bind(fee, now),
    c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
      SELECT ?, ?, 'CREDITS', ?, 'CONTRACT_DELIVERY_PROCEEDS', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), playerId, payout, id, now)
  ]);
  if ((result[0]?.meta?.changes ?? 0) !== 1)
    return c.json({ success: false, error: { code: "CONTRACT_SETTLEMENT_CONFLICT" } }, 409);
  return c.json({ success: true, data: { contractId: id, status: "COMPLETED", deliveredQuantity: contract.quantity, gross, fee, payout } });
});

app.post("/api/v1/contracts/:id/cancel", async c => {
  const playerId = c.get("playerId"), id = c.req.param("id"), now = Date.now();
  const contract = await c.env.DB.prepare("SELECT * FROM player_contracts WHERE id = ? AND status IN ('OPEN','ACCEPTED')")
    .bind(id).first<PlayerContractRow>();
  if (!contract || (contract.status === "OPEN" && contract.buyer_id !== playerId)
    || (contract.status === "ACCEPTED" && contract.seller_id !== playerId))
    return c.json({ success: false, error: { code: "CONTRACT_NOT_CANCELLABLE" } }, 409);
  if (contract.status === "OPEN") {
    const result = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE player_contracts SET status = 'CANCELLED' WHERE id = ? AND buyer_id = ? AND status = 'OPEN' AND EXISTS (SELECT 1 FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE')`)
        .bind(id, playerId, playerId, id),
      c.env.DB.prepare(`UPDATE wallets SET credits = credits +
        COALESCE((SELECT amount FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE'),0),
        updated_at = ? WHERE user_id = ? AND changes() = 1`)
        .bind(playerId, id, now, playerId),
      c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
        SELECT ?, ?, 'CREDITS', amount, 'CONTRACT_CANCEL_REFUND', ?, ?
        FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT'
          AND reference_id = ? AND status = 'ACTIVE' AND amount > 0 AND changes() = 1`)
        .bind(crypto.randomUUID(), playerId, id, now, playerId, id),
      c.env.DB.prepare("UPDATE escrows SET status = 'RELEASED', amount = 0 WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE' AND EXISTS (SELECT 1 FROM player_contracts WHERE id = ? AND status = 'CANCELLED')")
        .bind(playerId, id, id)
    ]);
    if ((result[0]?.meta?.changes ?? 0) !== 1) return c.json({ success: false, error: { code: "CONTRACT_CANCEL_CONFLICT" } }, 409);
  } else {
    const result = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE player_contracts SET status = 'CANCELLED' WHERE id = ? AND seller_id = ? AND status = 'ACCEPTED' AND EXISTS (SELECT 1 FROM inventories WHERE user_id = ? AND resource_id = player_contracts.resource_id AND quantity >= player_contracts.quantity AND reserved_quantity >= player_contracts.quantity) AND EXISTS (SELECT 1 FROM escrows WHERE user_id = player_contracts.buyer_id AND reference_type = 'PLAYER_CONTRACT' AND reference_id = player_contracts.id AND status = 'ACTIVE' AND amount >= player_contracts.total_escrow)`)
        .bind(id, playerId, playerId),
      c.env.DB.prepare(`UPDATE inventories SET reserved_quantity = reserved_quantity - ?
        WHERE user_id = ? AND resource_id = ? AND reserved_quantity >= ? AND changes() = 1`)
        .bind(contract.quantity, playerId, contract.resource_id, contract.quantity),
      c.env.DB.prepare(`UPDATE wallets SET credits = credits +
        COALESCE((SELECT amount FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE'),0),
        updated_at = ? WHERE user_id = ? AND changes() = 1`)
        .bind(contract.buyer_id, id, now, contract.buyer_id),
      c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
        SELECT ?, ?, 'CREDITS', amount, 'CONTRACT_SELLER_CANCEL_REFUND', ?, ?
        FROM escrows WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT'
          AND reference_id = ? AND status = 'ACTIVE' AND amount > 0 AND changes() = 1`)
        .bind(crypto.randomUUID(), contract.buyer_id, id, now, contract.buyer_id, id),
      c.env.DB.prepare("UPDATE escrows SET status = 'RELEASED', amount = 0 WHERE user_id = ? AND reference_type = 'PLAYER_CONTRACT' AND reference_id = ? AND status = 'ACTIVE' AND EXISTS (SELECT 1 FROM player_contracts WHERE id = ? AND status = 'CANCELLED')")
        .bind(contract.buyer_id, id, id)
    ]);
    if ((result[0]?.meta?.changes ?? 0) !== 1 || (result[1]?.meta?.changes ?? 0) !== 1)
      return c.json({ success: false, error: { code: "CONTRACT_CANCEL_CONFLICT" } }, 409);
  }
  return c.json({ success: true, data: { contractId: id, status: "CANCELLED" } });
});


const MARKET_FEE_BPS = 200;
const MARKET_MAX_PRICE = 10_000_000;
const MARKET_MAX_QUANTITY = 1_000_000;

type MarketOrderRow = {
  id: string; user_id: string; resource_id: string; side: "BUY" | "SELL";
  price: number; quantity: number; remaining_quantity: number; status: string; created_at: number;
};

async function executeMarketFill(db: D1Database, buy: MarketOrderRow, sell: MarketOrderRow, quantity: number, executionPrice: number, now: number) {
  const gross = executionPrice * quantity;
  const reservedCost = buy.price * quantity;
  const refund = reservedCost - gross;
  const fee = Math.floor(gross * MARKET_FEE_BPS / 10_000);
  const sellerCredit = gross - fee;
  const tradeId = crypto.randomUUID();

  const result = await db.batch([
    db.prepare(`UPDATE market_orders SET remaining_quantity = remaining_quantity - ?,
      status = CASE WHEN remaining_quantity = ? THEN 'FILLED' ELSE 'PARTIALLY_FILLED' END
      WHERE id = ? AND remaining_quantity >= ? AND status IN ('OPEN','PARTIALLY_FILLED')
      AND EXISTS (SELECT 1 FROM market_orders opposite WHERE opposite.id = ?
        AND opposite.remaining_quantity >= ? AND opposite.status IN ('OPEN','PARTIALLY_FILLED')
        AND opposite.side = 'SELL' AND opposite.resource_id = ? AND opposite.price <= ?)
      AND EXISTS (SELECT 1 FROM escrows e WHERE e.user_id = ? AND e.reference_type = 'MARKET_BUY_ORDER'
        AND e.reference_id = ? AND e.status = 'ACTIVE' AND e.amount >= ?)
      AND EXISTS (SELECT 1 FROM inventories i WHERE i.user_id = ? AND i.resource_id = ?
        AND i.quantity >= ? AND i.reserved_quantity >= ?)
      AND (SELECT COALESCE(SUM(quantity), 0) FROM inventories WHERE user_id = ?) + ?
        <= COALESCE((SELECT 1000 + (level - 1) * 500 FROM player_warehouses WHERE user_id = ?), 1000)`)
      .bind(quantity, quantity, buy.id, quantity, sell.id, quantity, buy.resource_id, buy.price,
        buy.user_id, buy.id, buy.price * quantity, sell.user_id, sell.resource_id, quantity, quantity,
        buy.user_id, quantity, buy.user_id),
    db.prepare(`UPDATE market_orders SET remaining_quantity = remaining_quantity - ?,
      status = CASE WHEN remaining_quantity = ? THEN 'FILLED' ELSE 'PARTIALLY_FILLED' END
      WHERE id = ? AND remaining_quantity >= ? AND status IN ('OPEN','PARTIALLY_FILLED')
        AND changes() = 1`)
      .bind(quantity, quantity, sell.id, quantity),
    db.prepare(`UPDATE escrows SET amount = amount - ?,
      status = CASE WHEN amount = ? THEN 'RELEASED' ELSE 'ACTIVE' END
      WHERE user_id = ? AND reference_type = 'MARKET_BUY_ORDER' AND reference_id = ?
        AND status = 'ACTIVE' AND amount >= ? AND changes() = 1`)
      .bind(reservedCost, reservedCost, buy.user_id, buy.id, reservedCost),
    db.prepare(`UPDATE inventories SET quantity = quantity - ?, reserved_quantity = reserved_quantity - ?
      WHERE user_id = ? AND resource_id = ? AND quantity >= ? AND reserved_quantity >= ?
        AND changes() = 1`)
      .bind(quantity, quantity, sell.user_id, sell.resource_id, quantity, quantity),
    db.prepare(`INSERT INTO inventories (user_id, resource_id, quantity, reserved_quantity)
      SELECT ?, ?, ?, 0 WHERE changes() = 1
      ON CONFLICT(user_id, resource_id) DO UPDATE SET quantity = quantity + excluded.quantity`)
      .bind(buy.user_id, buy.resource_id, quantity),
    db.prepare(`UPDATE wallets SET credits = credits + ?, updated_at = ?
      WHERE user_id = ? AND changes() = 1`).bind(refund, now, buy.user_id),
    db.prepare(`UPDATE wallets SET credits = credits + ?, updated_at = ?
      WHERE user_id = ? AND changes() = 1`).bind(sellerCredit, now, sell.user_id),
    db.prepare(`UPDATE city_treasury SET credits = credits + ?, updated_at = ?
      WHERE id = 1 AND changes() = 1`).bind(fee, now),
    db.prepare(`INSERT INTO market_trades
      (id, buy_order_id, sell_order_id, buyer_id, seller_id, resource_id, price, quantity, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`)
      .bind(tradeId, buy.id, sell.id, buy.user_id, sell.user_id, buy.resource_id, executionPrice, quantity, now),
    db.prepare(`INSERT INTO transactions (id, user_id, currency, amount, type, reference_id, created_at)
      SELECT ?, ?, 'CREDITS', ?, 'MARKET_SELL_PROCEEDS', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), sell.user_id, sellerCredit, tradeId, now),
    ...(refund > 0 ? [db.prepare(`INSERT INTO transactions
      (id, user_id, currency, amount, type, reference_id, created_at)
      SELECT ?, ?, 'CREDITS', ?, 'MARKET_BUY_PRICE_REFUND', ?, ? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), buy.user_id, refund, tradeId, now)] : [])
  ]);
  return result.slice(0, 10).every(item => (item?.meta?.changes ?? 0) === 1)
    && (refund === 0 || (result[10]?.meta?.changes ?? 0) === 1);
}

async function matchMarketOrder(db: D1Database, orderId: string, now: number) {
  const incoming = await db.prepare("SELECT * FROM market_orders WHERE id = ?").bind(orderId).first<MarketOrderRow>();
  if (!incoming) return [];
  const oppositeSide = incoming.side === "BUY" ? "SELL" : "BUY";
  const candidates = await db.prepare(`SELECT * FROM market_orders
    WHERE resource_id = ? AND side = ? AND status IN ('OPEN','PARTIALLY_FILLED')
      AND remaining_quantity > 0 AND user_id != ?
      AND (? = 'BUY' AND price <= ? OR ? = 'SELL' AND price >= ?)
    ORDER BY CASE WHEN side = 'SELL' THEN price END ASC,
      CASE WHEN side = 'BUY' THEN price END DESC, created_at ASC
    LIMIT 50`)
    .bind(incoming.resource_id, oppositeSide, incoming.user_id, incoming.side, incoming.price, incoming.side, incoming.price)
    .all<MarketOrderRow>();
  const fills: { price: number; quantity: number; fee: number }[] = [];
  for (const candidate of candidates.results ?? []) {
    const latestIncoming = await db.prepare("SELECT * FROM market_orders WHERE id = ? AND status IN ('OPEN','PARTIALLY_FILLED')").bind(orderId).first<MarketOrderRow>();
    if (!latestIncoming) break;
    const latestOpposite = await db.prepare("SELECT * FROM market_orders WHERE id = ? AND status IN ('OPEN','PARTIALLY_FILLED')").bind(candidate.id).first<MarketOrderRow>();
    if (!latestOpposite) continue;
    const buy = latestIncoming.side === "BUY" ? latestIncoming : latestOpposite;
    const sell = latestIncoming.side === "SELL" ? latestIncoming : latestOpposite;
    if (buy.price < sell.price) continue;
    const quantity = Math.min(buy.remaining_quantity, sell.remaining_quantity);
    if (quantity <= 0) continue;
    const executionPrice = candidate.price;
    const success = await executeMarketFill(db, buy, sell, quantity, executionPrice, now);
    if (success) {
      fills.push({ price: executionPrice, quantity, fee: Math.floor(executionPrice * quantity * MARKET_FEE_BPS / 10_000) });
    }
  }
  return fills;
}

app.get("/api/v1/market", async c => {
  const playerId = c.get("playerId");
  const code = c.req.query("resource") ?? "METAL";
  const resource = await c.env.DB.prepare("SELECT id, code, name, category FROM resources WHERE code = ?").bind(code).first<{id:string;code:string;name:string;category:string}>();
  if (!resource) return c.json({ success: false, error: { code: "RESOURCE_NOT_FOUND" } }, 404);
  const [buyBook, sellBook, myOrders, trades, inventory, wallet, treasury] = await Promise.all([
    c.env.DB.prepare(`SELECT price, SUM(remaining_quantity) AS quantity, COUNT(*) AS orders
      FROM market_orders WHERE resource_id = ? AND side = 'BUY' AND status IN ('OPEN','PARTIALLY_FILLED')
      GROUP BY price ORDER BY price DESC LIMIT 12`).bind(resource.id).all(),
    c.env.DB.prepare(`SELECT price, SUM(remaining_quantity) AS quantity, COUNT(*) AS orders
      FROM market_orders WHERE resource_id = ? AND side = 'SELL' AND status IN ('OPEN','PARTIALLY_FILLED')
      GROUP BY price ORDER BY price ASC LIMIT 12`).bind(resource.id).all(),
    c.env.DB.prepare(`SELECT id, side, price, quantity, remaining_quantity AS remainingQuantity, status, created_at AS createdAt
      FROM market_orders WHERE user_id = ? AND resource_id = ? AND status IN ('OPEN','PARTIALLY_FILLED')
      ORDER BY created_at DESC LIMIT 30`).bind(playerId, resource.id).all(),
    c.env.DB.prepare(`SELECT t.id, t.price, t.quantity, t.created_at AS createdAt,
      buyer.display_name AS buyerName, seller.display_name AS sellerName,
      CASE WHEN t.buyer_id = ? THEN 'BUY' WHEN t.seller_id = ? THEN 'SELL' ELSE 'OTHER' END AS mySide
      FROM market_trades t JOIN users buyer ON buyer.id = t.buyer_id
      JOIN users seller ON seller.id = t.seller_id
      WHERE t.resource_id = ? ORDER BY t.created_at DESC LIMIT 20`).bind(playerId, playerId, resource.id).all(),
    c.env.DB.prepare("SELECT i.quantity, i.reserved_quantity AS reservedQuantity FROM inventories i WHERE i.user_id = ? AND i.resource_id = ?").bind(playerId, resource.id).first<{quantity:number;reservedQuantity:number}>(),
    c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>(),
    c.env.DB.prepare("SELECT credits FROM city_treasury WHERE id = 1").first<{credits:number}>()
  ]);
  return c.json({ success: true, data: { resource, buyBook: buyBook.results ?? [], sellBook: sellBook.results ?? [],
    myOrders: myOrders.results ?? [], trades: trades.results ?? [], inventory: inventory ?? {quantity:0,reservedQuantity:0},
    balance: wallet?.credits ?? 0, cityTreasury: treasury?.credits ?? 0, feeBps: MARKET_FEE_BPS } });
});

app.post("/api/v1/market/orders", async c => {
  const parsed = z.object({
    side: z.enum(["BUY", "SELL"]),
    resourceCode: z.string().min(2).max(32),
    price: z.number().int().positive().max(MARKET_MAX_PRICE),
    quantity: z.number().int().positive().max(MARKET_MAX_QUANTITY)
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ success: false, error: { code: "INVALID_MARKET_ORDER" } }, 400);
  const key = c.req.header("Idempotency-Key");
  if (!key || key.length < 8 || key.length > 128) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REQUIRED" } }, 400);
  const playerId = c.get("playerId"), now = Date.now(), id = crypto.randomUUID();
  const { side, resourceCode, price, quantity } = parsed.data;
  const previous = await c.env.DB.prepare("SELECT action, result_json FROM idempotency_keys WHERE user_id = ? AND key = ?")
    .bind(playerId, key).first<{action:string;result_json:string|null}>();
  if (previous) {
    if (previous.action !== "MARKET_ORDER") return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    if (!previous.result_json) return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_IN_PROGRESS" } }, 409);
    const replay = JSON.parse(previous.result_json);
    const replayOrder = replay.data?.order;
    if (!replayOrder || replayOrder.side !== side || replayOrder.price !== price
      || replayOrder.quantity !== quantity || replayOrder.resourceCode !== resourceCode) {
      return c.json({ success: false, error: { code: "IDEMPOTENCY_KEY_REUSED" } }, 409);
    }
    return c.json(replay);
  }
  const resource = await c.env.DB.prepare("SELECT id FROM resources WHERE code = ?").bind(resourceCode).first<{id:string}>();
  if (!resource) return c.json({ success: false, error: { code: "RESOURCE_NOT_FOUND" } }, 404);
  const total = price * quantity;
  if (!Number.isSafeInteger(total)) return c.json({ success: false, error: { code: "ORDER_VALUE_TOO_LARGE" } }, 400);
  let inserted = false;
  if (side === "BUY") {
    const result = await c.env.DB.batch([
      c.env.DB.prepare("INSERT OR IGNORE INTO idempotency_keys (user_id,key,action,result_json,created_at) VALUES (?,?,'MARKET_ORDER',NULL,?)")
        .bind(playerId, key, now),
      c.env.DB.prepare("UPDATE wallets SET credits = credits - ?, updated_at = ? WHERE user_id = ? AND credits >= ? AND changes() = 1")
        .bind(total, now, playerId, total),
      c.env.DB.prepare(`INSERT INTO market_orders (id,user_id,resource_id,side,price,quantity,remaining_quantity,status,created_at)
        SELECT ?, ?, ?, 'BUY', ?, ?, ?, 'OPEN', ? WHERE changes() = 1`)
        .bind(id, playerId, resource.id, price, quantity, quantity, now),
      c.env.DB.prepare(`INSERT INTO escrows (id,user_id,currency,amount,reference_type,reference_id,status,created_at)
        SELECT ?, ?, 'CREDITS', ?, 'MARKET_BUY_ORDER', ?, 'ACTIVE', ? WHERE changes() = 1`)
        .bind(crypto.randomUUID(), playerId, total, id, now),
      c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
        SELECT ?, ?, 'CREDITS', ?, 'MARKET_BUY_ESCROW', ?, ? WHERE changes() = 1`)
        .bind(crypto.randomUUID(), playerId, -total, id, now)
    ]);
    inserted = (result[0]?.meta?.changes ?? 0) === 1 && (result[2]?.meta?.changes ?? 0) === 1 && (result[3]?.meta?.changes ?? 0) === 1;
    if (!inserted) {
      if ((result[0]?.meta?.changes ?? 0) === 1) {
        await c.env.DB.prepare("DELETE FROM idempotency_keys WHERE user_id = ? AND key = ? AND action = 'MARKET_ORDER' AND result_json IS NULL AND created_at = ? AND NOT EXISTS (SELECT 1 FROM market_orders WHERE id = ?)")
          .bind(playerId, key, now, id).run();
      }
      const replay = await c.env.DB.prepare("SELECT action,result_json FROM idempotency_keys WHERE user_id = ? AND key = ?")
        .bind(playerId, key).first<{action:string;result_json:string|null}>();
      if (replay?.action === "MARKET_ORDER" && replay.result_json) return c.json(JSON.parse(replay.result_json));
      if (replay) return c.json({ success: false, error: { code: replay.action === "MARKET_ORDER" ? "IDEMPOTENCY_KEY_IN_PROGRESS" : "IDEMPOTENCY_KEY_REUSED" } }, 409);
      const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
      return c.json({ success: false, error: { code: wallet && wallet.credits < total ? "INSUFFICIENT_FUNDS" : "ORDER_CREATE_FAILED" } }, 409);
    }
  } else {
    const result = await c.env.DB.batch([
      c.env.DB.prepare("INSERT OR IGNORE INTO idempotency_keys (user_id,key,action,result_json,created_at) VALUES (?,?,'MARKET_ORDER',NULL,?)")
        .bind(playerId, key, now),
      c.env.DB.prepare("UPDATE inventories SET reserved_quantity = reserved_quantity + ? WHERE user_id = ? AND resource_id = ? AND quantity - reserved_quantity >= ? AND changes() = 1")
        .bind(quantity, playerId, resource.id, quantity),
      c.env.DB.prepare(`INSERT INTO market_orders (id,user_id,resource_id,side,price,quantity,remaining_quantity,status,created_at)
        SELECT ?, ?, ?, 'SELL', ?, ?, ?, 'OPEN', ? WHERE changes() = 1`)
        .bind(id, playerId, resource.id, price, quantity, quantity, now)
    ]);
    inserted = (result[0]?.meta?.changes ?? 0) === 1 && (result[2]?.meta?.changes ?? 0) === 1;
    if (!inserted) {
      if ((result[0]?.meta?.changes ?? 0) === 1) {
        await c.env.DB.prepare("DELETE FROM idempotency_keys WHERE user_id = ? AND key = ? AND action = 'MARKET_ORDER' AND result_json IS NULL AND created_at = ? AND NOT EXISTS (SELECT 1 FROM market_orders WHERE id = ?)")
          .bind(playerId, key, now, id).run();
      }
      const replay = await c.env.DB.prepare("SELECT action,result_json FROM idempotency_keys WHERE user_id = ? AND key = ?")
        .bind(playerId, key).first<{action:string;result_json:string|null}>();
      if (replay?.action === "MARKET_ORDER" && replay.result_json) return c.json(JSON.parse(replay.result_json));
      if (replay) return c.json({ success: false, error: { code: replay.action === "MARKET_ORDER" ? "IDEMPOTENCY_KEY_IN_PROGRESS" : "IDEMPOTENCY_KEY_REUSED" } }, 409);
      return c.json({ success: false, error: { code: "INSUFFICIENT_RESOURCE_QUANTITY" } }, 409);
    }
  }
  const fills = await matchMarketOrder(c.env.DB, id, Date.now());
  const order = await c.env.DB.prepare(`SELECT o.id, o.side, o.price, o.quantity,
    o.remaining_quantity AS remainingQuantity, o.status, r.code AS resourceCode
    FROM market_orders o JOIN resources r ON r.id = o.resource_id WHERE o.id = ?`).bind(id).first();
  const wallet = await c.env.DB.prepare("SELECT credits FROM wallets WHERE user_id = ?").bind(playerId).first<{credits:number}>();
  const response = { success: true, data: { order, fills, balance: wallet?.credits ?? 0 } };
  await c.env.DB.prepare("UPDATE idempotency_keys SET result_json = ? WHERE user_id = ? AND key = ? AND action = 'MARKET_ORDER' AND result_json IS NULL")
    .bind(JSON.stringify(response), playerId, key).run();
  return c.json(response);
});

app.post("/api/v1/market/orders/:id/cancel", async c => {
  const playerId = c.get("playerId"), id = c.req.param("id"), now = Date.now();
  const order = await c.env.DB.prepare(`SELECT id, side, remaining_quantity AS remainingQuantity
    FROM market_orders WHERE id = ? AND user_id = ? AND status IN ('OPEN','PARTIALLY_FILLED')`)
    .bind(id, playerId).first<{id:string;side:"BUY"|"SELL";remainingQuantity:number}>();
  if (!order) return c.json({ success: false, error: { code: "ORDER_NOT_CANCELLABLE" } }, 409);
  if (order.side === "BUY") {
    const result = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE market_orders SET status = 'CANCELLED' WHERE id = ? AND user_id = ? AND status IN ('OPEN','PARTIALLY_FILLED')")
        .bind(id, playerId),
      c.env.DB.prepare(`UPDATE wallets SET credits = credits +
        COALESCE((SELECT amount FROM escrows WHERE user_id = ? AND reference_type = 'MARKET_BUY_ORDER' AND reference_id = ? AND status = 'ACTIVE'), 0),
        updated_at = ? WHERE user_id = ? AND changes() = 1`)
        .bind(playerId, id, now, playerId),
      c.env.DB.prepare(`INSERT INTO transactions (id,user_id,currency,amount,type,reference_id,created_at)
        SELECT ?, ?, 'CREDITS', amount, 'MARKET_BUY_CANCEL_REFUND', ?, ?
        FROM escrows WHERE user_id = ? AND reference_type = 'MARKET_BUY_ORDER'
          AND reference_id = ? AND status = 'ACTIVE' AND amount > 0 AND changes() = 1`)
        .bind(crypto.randomUUID(), playerId, id, now, playerId, id),
      c.env.DB.prepare("UPDATE escrows SET status = 'RELEASED', amount = 0 WHERE user_id = ? AND reference_type = 'MARKET_BUY_ORDER' AND reference_id = ? AND status = 'ACTIVE' AND EXISTS (SELECT 1 FROM market_orders WHERE id = ? AND status = 'CANCELLED')")
        .bind(playerId, id, id)
    ]);
    if ((result[0]?.meta?.changes ?? 0) !== 1) return c.json({ success: false, error: { code: "ORDER_CANCEL_CONFLICT" } }, 409);
  } else {
    const result = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE market_orders SET status = 'CANCELLED' WHERE id = ? AND user_id = ? AND status IN ('OPEN','PARTIALLY_FILLED')")
        .bind(id, playerId),
      c.env.DB.prepare(`UPDATE inventories SET reserved_quantity = reserved_quantity -
        (SELECT remaining_quantity FROM market_orders WHERE id = ?)
        WHERE user_id = ? AND resource_id = (SELECT resource_id FROM market_orders WHERE id = ?)
          AND reserved_quantity >= (SELECT remaining_quantity FROM market_orders WHERE id = ?)
          AND changes() = 1`)
        .bind(id, playerId, id, id)
    ]);
    if ((result[0]?.meta?.changes ?? 0) !== 1) return c.json({ success: false, error: { code: "ORDER_CANCEL_CONFLICT" } }, 409);
  }
  return c.json({ success: true, data: { orderId: id, status: "CANCELLED" } });
});

app.get("/api/v1/catalog", async c => {
  const buildings = await c.env.DB.prepare("SELECT * FROM building_catalog ORDER BY type").all();
  const resources = await c.env.DB.prepare("SELECT * FROM resources ORDER BY code").all();
  return c.json({ success: true, data: { buildings: buildings.results, resources: resources.results } });
});

export class DistrictRoom {
  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/event") {
      const payload = await request.json().catch(() => null);
      if (!payload || typeof payload.event !== "string") return new Response("Invalid event", { status: 400 });
      const message = JSON.stringify(payload);
      for (const socket of this.state.getWebSockets()) {
        try { socket.send(message); } catch { /* stale socket */ }
      }
      return Response.json({ ok: true });
    }

    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket upgrade required", { status: 426 });
    const playerId = request.headers.get("X-Player-Id");
    if (!playerId) return new Response("Unauthorized", { status: 401 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    server.send(JSON.stringify({ event: "district.connected", playerId, timestamp: Date.now() }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message === "string" && message === "ping") ws.send("pong");
  }

  webSocketClose(ws: WebSocket) {
    try { ws.close(); } catch { /* already closed */ }
  }
}
export default {
  fetch: (request: Request, env: Env, executionCtx: ExecutionContext) => app.fetch(request, env, executionCtx),
  scheduled: (_controller: ScheduledController, env: Env, executionCtx: ExecutionContext) => {
    executionCtx.waitUntil(runProductionAutomationTick(env.DB, Date.now()));
  }
};
