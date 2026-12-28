import { useEffect, useRef, useState } from "react";
import { Application, extend, useTick } from "@pixi/react";
import { Assets, Container, Graphics, Sprite, Texture } from "pixi.js";
import { gridToScreen } from "../game/isometric";
import { getBuildingVisual } from "./assetManifest";
import { BatuCompanion, Prologue } from "./Prologue";

extend({ Container, Graphics, Sprite });

type Plot = {
  id: string; plotNumber: number; x: number; y: number; landType: string;
  basePrice: number; status: string; ownerId: string | null;
  buildingType?: string | null; buildingName?: string | null; buildingLevel?: number | null;
};
type QuestProgress = { id: string; title: string; description: string; progress: number; target: number; completed: boolean; reward: number; completedAt?: number | null };
type DailyMissionProgress = { code: string; title: string; description: string; activity: "steps" | "landPurchases" | "buildings"; progress: number; target: number; reward: number; completed: boolean; claimed: boolean; claimedAt?: number | null };
type CityEventAnnouncement = { milestone: number; progress: number; target: number; createdAt: number };
type CityEventHistoryItem = { date: string; code: string; progress: number; target: number; reward: number; updatedAt: number; participants: number; completed: number };
type CityEventProgress = { code: string; date: string; title: string; description: string; districtId: string; districtName: string; activity: "steps" | "landPurchases" | "buildings"; progress: number; target: number; reward: number; completed: boolean; claimed: boolean; claimedAt?: number | null; nextResetAt: number; personalContribution: number; minContribution: number; participants: number; announcements?: CityEventAnnouncement[] };
type DemoDailyState = { date: string; steps: number; landPurchases: number; buildings: number; claimed: string[] };
const DAILY_DEMO_KEY = "neon-city-daily-demo";
const dailyMissionCatalog = [
  { code: "walk_5", title: "Патруль улиц", description: "Сделайте 5 шагов по городу.", activity: "steps" as const, target: 5, reward: 50 },
  { code: "buy_land", title: "Новый актив", description: "Приобретите участок сегодня.", activity: "landPurchases" as const, target: 1, reward: 100 },
  { code: "build_today", title: "Городской созидатель", description: "Постройте здание сегодня.", activity: "buildings" as const, target: 1, reward: 150 }
];
function currentDailyDate() { return new Date().toISOString().slice(0, 10); }
function readDemoDailyState(): DemoDailyState {
  try {
    const value = JSON.parse(localStorage.getItem(DAILY_DEMO_KEY) ?? "null");
    if (value?.date === currentDailyDate()) return { date: value.date, steps: value.steps ?? 0, landPurchases: value.landPurchases ?? 0, buildings: value.buildings ?? 0, claimed: value.claimed ?? [] };
  } catch { /* start a fresh daily cycle */ }
  return { date: currentDailyDate(), steps: 0, landPurchases: 0, buildings: 0, claimed: [] };
}
function toDailyMissionProgress(state: DemoDailyState): DailyMissionProgress[] {
  return dailyMissionCatalog.map(mission => {
    const count = state[mission.activity];
    return { ...mission, progress: Math.min(count, mission.target), completed: count >= mission.target, claimed: state.claimed.includes(mission.code) };
  });
}
const cityEventCatalog = [
  { code: "event_steppe_patrol", title: "Огни степи", description: "Вместе пройдите 80 клеток и осветите периметр Степных Окраин.", districtId: "steppe", districtName: "Степные Окраины", activity: "steps" as const, target: 8, reward: 120 },
  { code: "event_forge_pulse", title: "Пульс кузницы", description: "Вместе постройте 10 зданий и запустите производственный квартал.", districtId: "forge", districtName: "Кузница", activity: "buildings" as const, target: 1, reward: 180 },
  { code: "event_trade_fair", title: "Ярмарка Нео-Улуса", description: "Вместе приобретите 10 участков и откройте новые точки торговли.", districtId: "trade", districtName: "Торговый тракт", activity: "landPurchases" as const, target: 1, reward: 140 }
];
function toCityEventProgress(state: DemoDailyState): CityEventProgress {
  const dayNumber = Math.floor(Date.now() / 86_400_000);
  const event = cityEventCatalog[dayNumber % cityEventCatalog.length];
  const count = state[event.activity];
  const now = Date.now();
  const nextResetAt = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1);
  return { ...event, date: currentDailyDate(), progress: Math.min(count, event.target), completed: count >= event.target,
    claimed: state.claimed.includes(event.code), nextResetAt, personalContribution: count, minContribution: 1, participants: 1 };
}
function saveDemoDailyState(state: DemoDailyState) {
  localStorage.setItem(DAILY_DEMO_KEY, JSON.stringify(state));
}
type BuildingCatalogItem = { type: string; name: string; baseCost: number; maxLevel: number; category?: string; incomePerHour?: number; upkeepPerHour?: number; resourceCode?: string | null; resourcePerHour?: number };
type EconomyInventoryItem = { code: string; name: string; quantity: number };
type EconomySnapshot = { balance: number; settledCredits: number; incomePerHour: number; upkeepPerHour: number; netPerHour: number; buildings: { id: string; plotId: string; name: string; level: number; maxLevel: number; upgradeCost: number | null; state: string; incomePerHour: number; upkeepPerHour: number; netPerHour: number; resourceCode: string | null; resourcePerHour: number }[]; produced: Record<string, number>; inventory: EconomyInventoryItem[]; warehouse: { level: number; capacity: number; used: number; upgradeCost: number | null; maxLevel: number } };
type MarketLevel = { price: number; quantity: number; orders: number };
type MarketOrder = { id: string; side: "BUY" | "SELL"; price: number; quantity: number; remainingQuantity: number; status: string; createdAt: number };
type MarketTrade = { id: string; price: number; quantity: number; createdAt: number; buyerName: string; sellerName: string; mySide: "BUY" | "SELL" | "OTHER" };
type MarketSnapshot = { resource: { id: string; code: string; name: string; category: string }; buyBook: MarketLevel[]; sellBook: MarketLevel[]; myOrders: MarketOrder[]; trades: MarketTrade[]; inventory: { quantity: number; reservedQuantity: number }; balance: number; cityTreasury: number; feeBps: number };
type PlayerContract = { id: string; quantity: number; unitPrice: number; totalEscrow: number; status?: string; expiresAt: number; createdAt: number; acceptedAt?: number | null; completedAt?: number | null; resourceCode: string; resourceName: string; buyerName?: string; sellerName?: string; myRole?: "BUYER" | "SELLER"; durationDays?: number };
type ContractsSnapshot = { available: PlayerContract[]; mine: PlayerContract[]; inventory: { resourceCode: string; quantity: number; reservedQuantity: number }[]; balance: number; feeBps: number };
type ProductionRecipe = { id: string; name: string; buildingTypes: string[]; outputCode: string; outputName: string; outputQuantity: number; durationSec: number; inputs: { code: string; name: string; quantity: number }[] };
type ProductionBusiness = { id: string; buildingType: string; buildingId: string; buildingName: string; level: number; state: string; autoEnabled: number; autoRecipeId: string | null; inventory: { code: string; name: string; quantity: number; reservedQuantity: number }[]; storageCapacity: number; recipes: ProductionRecipe[] };
type ProductionJob = { id: string; businessId: string; recipeId: string; startedAt: number; completesAt: number; status: string; outputCode: string; outputName: string; outputQuantity: number; buildingName: string };
type ProductionSnapshot = { businesses: ProductionBusiness[]; jobs: ProductionJob[]; recipes: ProductionRecipe[]; inventory: { code: string; name: string; quantity: number; reservedQuantity: number }[]; serverTime: number };
type LogisticsBusiness = { id: string; buildingName: string; businessType: string; level: number; gridX: number; gridY: number; storageCapacity: number; storageUsed: number; inventory: { code: string; name: string; quantity: number; reservedQuantity: number }[] };
type LogisticsVehicle = { id: string; code: string; name: string; cargoCapacity: number; speedMultiplier: number; status: "AVAILABLE" | "IN_SERVICE"; condition: number; fuel: number; fuelCapacity: number; fuelType: "ENERGY" | "FUEL"; fuelPerTrip: number; purchasedAt: number; depotId: string | null; depotPlotNumber: number | null };
type LogisticsVehicleType = { code: string; name: string; cargoCapacity: number; speedMultiplier: number; purchaseCost: number; fuelType: "ENERGY" | "FUEL"; fuelCapacity: number; fuelPerTrip: number };
type LogisticsRoad = { id: string; plotId: string; level: number; gridX: number; gridY: number };
type LogisticsRoadSite = { plotId: string; plotNumber: number; gridX: number; gridY: number };
type LogisticsDepot = { id: string; plotId: string; level: number; gridX: number; gridY: number; plotNumber: number; parkingCapacity: number };
type LogisticsDepotSite = { plotId: string; plotNumber: number; gridX: number; gridY: number };
type LogisticsServiceStation = { id: string; plotId: string; stationType: "ENERGY" | "FUEL"; stock: number; capacity: number; plotNumber: number; gridX: number; gridY: number; isOwn: boolean; unitPrice: number };
type LogisticsRepairWorkshop = { id: string; plotId: string; componentStock: number; componentCapacity: number; plotNumber: number; gridX: number; gridY: number; isOwn: boolean };
type LogisticsSnapshot = { businesses: LogisticsBusiness[]; roads: LogisticsRoad[]; roadBuildSites: LogisticsRoadSite[]; depots: LogisticsDepot[]; depotBuildSites: LogisticsDepotSite[]; serviceStations: LogisticsServiceStation[]; serviceStationBuildSites: LogisticsDepotSite[]; repairWorkshops: LogisticsRepairWorkshop[]; repairWorkshopBuildSites: LogisticsDepotSite[]; fleetCapacity: number; fleetCount: number; transfers: { id: string; businessId: string; vehicleId: string | null; buildingName: string; resourceCode: string; resourceName: string; direction: string; quantity: number; fee: number; status: string; departureAt: number; arrivesAt: number; gridX: number; gridY: number; depotGridX: number | null; depotGridY: number | null }[]; centralInventory: { code: string; name: string; quantity: number; reservedQuantity: number }[]; fleet: LogisticsVehicle[]; vehicleCatalog: LogisticsVehicleType[]; serverTime: number };
const demoLogisticsVehicleCatalog: LogisticsVehicleType[] = [
  { code: "DRONE", name: "Грузовой дрон", cargoCapacity: 100, speedMultiplier: 2, purchaseCost: 3500, fuelType: "ENERGY", fuelCapacity: 100, fuelPerTrip: 5 },
  { code: "VAN", name: "Электрофургон", cargoCapacity: 500, speedMultiplier: 1, purchaseCost: 8000, fuelType: "ENERGY", fuelCapacity: 200, fuelPerTrip: 10 },
  { code: "TRUCK", name: "Тяжёлый грузовик", cargoCapacity: 2000, speedMultiplier: 0.7, purchaseCost: 18000, fuelType: "FUEL", fuelCapacity: 500, fuelPerTrip: 25 }
];
const demoBuildingCatalog: BuildingCatalogItem[] = [
  { type: "SHOP", name: "Неон-магазин", baseCost: 2500, maxLevel: 10, category: "Торговля", incomePerHour: 110, upkeepPerHour: 20 },
  { type: "FACTORY", name: "Кибер-фабрика", baseCost: 5000, maxLevel: 10, category: "Производство", incomePerHour: 180, upkeepPerHour: 55, resourceCode: "METAL", resourcePerHour: 2 },
  { type: "OFFICE", name: "Дата-офис", baseCost: 4000, maxLevel: 10, category: "Сервисы", incomePerHour: 150, upkeepPerHour: 35, resourceCode: "ELECTRONICS", resourcePerHour: 1 },
  { type: "POWER_PLANT", name: "Энергоузел", baseCost: 6000, maxLevel: 10, category: "Энергетика", incomePerHour: 130, upkeepPerHour: 50, resourceCode: "ENERGY", resourcePerHour: 3 }
];
type Avatar = {
  playerId: string; displayName: string; gridX: number; gridY: number;
  facing?: string; moving?: boolean; appearance?: Record<string, unknown>;
};
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";
const API = import.meta.env.VITE_API_URL ?? "";
const DEMO_AVATAR_KEY = "neon-city-demo-avatar";
const demoPlots: Plot[] = Array.from({ length: 200 }, (_, index) => {
  const n = index + 1;
  return {
    id: `plot-${String(n).padStart(3, "0")}`, plotNumber: n,
    x: (n - 1) % 20, y: Math.floor((n - 1) / 20),
    landType: n % 10 === 0 ? "PREMIUM" : n % 3 === 0 ? "COMMERCIAL" : "STANDARD",
    basePrice: n % 10 === 0 ? 6000 : n % 3 === 0 ? 4000 : 3000,
    status: "AVAILABLE", ownerId: null
  };
});
type DemoSave = { balance: number; ownedPlotIds: string[]; buildings?: Record<string, string>; achievements?: string[] };
const DEMO_SAVE_KEY = "neon-city-demo-save";
function readDemoSave(): DemoSave {
  try {
    const value = JSON.parse(localStorage.getItem(DEMO_SAVE_KEY) ?? "null");
    if (value && Number.isFinite(value.balance) && Array.isArray(value.ownedPlotIds)) return { ...value, buildings: value.buildings ?? {}, achievements: value.achievements ?? [] };
  } catch { /* use fresh test account */ }
  return { balance: 10000, ownedPlotIds: [] };
}
function readDemoAvatar(): Avatar {
  try {
    const value = JSON.parse(localStorage.getItem(DEMO_AVATAR_KEY) ?? "null");
    if (value && Number.isInteger(value.gridX) && Number.isInteger(value.gridY)) return value;
  } catch { /* use spawn */ }
  return { playerId: "demo-player", displayName: "YOU", gridX: 10, gridY: 5, facing: "S" };
}

type ZoneId = "steppe" | "forge" | "trade" | "neon";
const zones: { id: ZoneId; name: string; subtitle: string; color: number; css: string }[] = [
  { id: "steppe", name: "Степные окраины", subtitle: "Жильё · старт", color: 0x62d8c7, css: "#62d8c7" },
  { id: "forge", name: "Кузница", subtitle: "Промзона · производство", color: 0xffb45e, css: "#ffb45e" },
  { id: "trade", name: "Торговый тракт", subtitle: "Магазины · обмен", color: 0xf15bb5, css: "#f15bb5" },
  { id: "neon", name: "Неоновый центр", subtitle: "Офисы · премиум", color: 0x9b7bff, css: "#9b7bff" }
];
function zoneFor(x: number, y: number): ZoneId {
  if (y < 5) return x < 10 ? "steppe" : "trade";
  return x < 10 ? "forge" : "neon";
}
function CityBackdrop() {
  return <pixiGraphics draw={g => {
    g.clear();
    g.rect(0, 0, 760, 420).fill({ color: 0x080d20, alpha: 0.01 });
    for (let i = 0; i < 48; i++) {
      const x = (i * 137 + 29) % 750;
      const y = (i * 71 + 17) % 410;
      g.circle(x, y, i % 5 === 0 ? 1.8 : 1).fill({ color: 0x9adfff, alpha: 0.18 + (i % 4) * 0.08 });
    }
    // Distant skyline frames the playable land without pretending that plots already contain buildings.
    const towers = [
      [18, 205, 42, 130], [68, 174, 34, 161], [112, 226, 28, 109],
      [700, 28, 38, 118], [650, 10, 30, 136], [602, 45, 34, 101]
    ];
    towers.forEach(([x, y, w, h], i) => {
      g.rect(x, y, w, h).fill({ color: i % 2 ? 0x172447 : 0x111d3a, alpha: 0.78 });
      g.rect(x + 5, y + 8, 2, h - 18).fill({ color: i % 2 ? 0x9b5de5 : 0x00f5d4, alpha: 0.42 });
      for (let wy = y + 13; wy < y + h - 10; wy += 17) {
        g.rect(x + 12, wy, Math.max(4, w - 19), 2).fill({ color: i % 2 ? 0xf15bb5 : 0x00f5d4, alpha: 0.35 });
      }
    });
    // City perimeter and the two main transit corridors.
    const a = gridToScreen(0, 0), b = gridToScreen(20, 0), c = gridToScreen(20, 10), d = gridToScreen(0, 10);
    g.moveTo(a.x + 270, a.y + 81).lineTo(b.x + 270, b.y + 81).lineTo(c.x + 270, c.y + 81).lineTo(d.x + 270, d.y + 81).closePath()
      .stroke({ color: 0x4b789d, width: 2, alpha: 0.72 });
    const road1 = gridToScreen(10, 0), road2 = gridToScreen(10, 10);
    const road3 = gridToScreen(0, 5), road4 = gridToScreen(20, 5);
    // Main avenues have a dark road bed, neon edge lines and dashed center markings.
    g.moveTo(road1.x + 270, road1.y + 81).lineTo(road2.x + 270, road2.y + 81)
      .stroke({ color: 0x020817, width: 13, alpha: 0.92 });
    g.moveTo(road3.x + 270, road3.y + 81).lineTo(road4.x + 270, road4.y + 81)
      .stroke({ color: 0x020817, width: 13, alpha: 0.92 });
    g.moveTo(road1.x + 270, road1.y + 81).lineTo(road2.x + 270, road2.y + 81)
      .stroke({ color: 0x00f5d4, width: 1.8, alpha: 0.76 });
    g.moveTo(road3.x + 270, road3.y + 81).lineTo(road4.x + 270, road4.y + 81)
      .stroke({ color: 0xf15bb5, width: 1.8, alpha: 0.7 });
    for (let y = 1; y < 10; y += 2) {
      const p = gridToScreen(10, y);
      g.roundRect(p.x + 266, p.y + 78, 8, 2, 1).fill({ color: 0xc5fff9, alpha: 0.72 });
    }
    for (let x = 1; x < 20; x += 2) {
      const p = gridToScreen(x, 5);
      g.roundRect(p.x + 266, p.y + 78, 8, 2, 1).fill({ color: 0xffc1e6, alpha: 0.72 });
    }
    const junction = gridToScreen(10, 5);
    g.circle(junction.x + 270, junction.y + 81, 9).fill({ color: 0x071326, alpha: 0.92 });
    g.circle(junction.x + 270, junction.y + 81, 7).stroke({ color: 0xf5d76e, width: 1.5, alpha: 0.9 });
    // Road glints at avenue endpoints.
    [road1, road2, road3, road4].forEach(p => g.circle(p.x + 270, p.y + 81, 3).fill({ color: 0xf5d76e, alpha: 0.85 }));
    g.moveTo(18, 394).lineTo(742, 394).stroke({ color: 0x24466a, width: 1, alpha: 0.7 });
  }} />;
}
function Tile({ plot, selected, activeZone, onSelect }: { plot: Plot; selected: boolean; activeZone: ZoneId | null; onSelect: () => void }) {
  const p = gridToScreen(plot.x, plot.y);
  const zone = zoneFor(plot.x, plot.y);
  const zoneColor = zones.find(item => item.id === zone)?.color ?? 0x3c6a9c;
  const faded = activeZone !== null && activeZone !== zone;
  return <pixiGraphics x={p.x + 270} y={p.y + 81}
    draw={g => {
      g.clear();
      g.moveTo(0, 2).lineTo(22, 13).lineTo(0, 24).lineTo(-22, 13).closePath();
      g.fill({ color: selected ? 0xff3eb5 : plot.ownerId ? 0x263d67 : zoneColor, alpha: faded ? 0.18 : plot.ownerId ? 0.94 : 0.42 });
      g.stroke({ color: selected ? 0xffffff : plot.ownerId ? 0x65f5ff : zoneColor, width: selected ? 2.8 : 1.25, alpha: faded ? 0.22 : 0.95 });
      if (plot.ownerId && !faded) {
        g.moveTo(-9, 13).lineTo(0, 18).lineTo(9, 13).stroke({ color: 0x8cfaff, width: 1.4, alpha: 0.9 });
      }
      if (selected) g.circle(0, 13, 3).fill(0xffffff);
    }}
    eventMode="static" cursor="pointer" onPointerDown={onSelect} />;
}

function BuildingSprite({ plot, activeZone, selected }: { plot: Plot; activeZone: ZoneId | null; selected: boolean }) {
  const visual = getBuildingVisual(plot.buildingType);
  const src = visual.asset.src;
  const [texture, setTexture] = useState<Texture | null>(null);
  const [reveal, setReveal] = useState(1);
  const p = gridToScreen(plot.x, plot.y);
  const faded = activeZone !== null && activeZone !== zoneFor(plot.x, plot.y);

  useEffect(() => {
    let cancelled = false;
    if (!src) { setTexture(null); return; }
    Assets.load<Texture>(src).then(value => {
      if (!cancelled) setTexture(value);
    }).catch(() => {
      if (!cancelled) setTexture(null);
    });
    return () => { cancelled = true; };
  }, [src]);

  useEffect(() => {
    if (!texture) return;
    let frame = 0;
    let startedAt = 0;
    setReveal(0.72);
    const animate = (time: number) => {
      if (!startedAt) startedAt = time;
      const progress = Math.min(1, (time - startedAt) / 520);
      setReveal(0.72 + 0.28 * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [texture, plot.buildingType, plot.buildingLevel]);

  if (!src || !texture) return <>
    {/* Keep the plot readable while an asset loads or if its request fails. */}
    <pixiGraphics x={p.x + 270} y={p.y + 80} alpha={faded ? 0.22 : 1}
      draw={g => {
        g.clear();
        g.ellipse(0, 4, 25, 8).fill({ color: 0x020817, alpha: 0.62 });
        g.roundRect(-16, -25, 32, 28, 3).fill({ color: visual.color, alpha: 0.82 });
        g.moveTo(-19, -24).lineTo(0, -39).lineTo(19, -24).closePath()
          .fill({ color: 0x17243a, alpha: 0.98 })
          .stroke({ color: visual.color, width: 1.5, alpha: 0.95 });
        g.roundRect(-5, -16, 10, 19, 2).fill({ color: 0x07111f, alpha: 0.95 });
        g.roundRect(-13, -20, 6, 7, 1).fill({ color: 0x8dfaff, alpha: 0.9 });
        g.roundRect(7, -20, 6, 7, 1).fill({ color: 0x8dfaff, alpha: 0.9 });
      }} />
  </>;
  const baseWidth = visual.asset.width ?? 88;
  const baseHeight = visual.asset.height ?? 88;
  const level = Math.max(1, plot.buildingLevel ?? 1);
  // Higher levels grow subtly while keeping the footprint anchored to the plot.
  const scale = 1 + Math.min(level - 1, 9) * 0.045;
  const width = baseWidth * scale;
  const height = baseHeight * scale;
  const anchor = visual.asset.anchor ?? [0.5, 0.9];

  return <>
    {!faded && <pixiGraphics x={p.x + 270} y={p.y + 80}
      draw={g => {
        g.clear();
        // Layered ground shadow and a restrained neon spill beneath the structure.
        g.ellipse(0, 5, 35 + level * 1.2, 10 + level * 0.35).fill({ color: 0x020817, alpha: 0.62 });
        g.ellipse(0, 4, 27 + level, 6 + level * 0.25).fill({ color: visual.color, alpha: selected ? 0.22 : 0.12 });
        if (selected) g.ellipse(0, 4, 39 + level, 13 + level * 0.4).stroke({ color: 0x8dfaff, width: 1.5, alpha: 0.82 });
      }} />}
    <pixiSprite texture={texture} x={p.x + 270} y={p.y + 80} width={width} height={height}
      anchor={{ x: anchor[0], y: anchor[1] }} alpha={faded ? 0.22 : 1} />
    {!faded && <pixiGraphics x={p.x + 270 + width * 0.34} y={p.y + 80 - height * 0.82}
      draw={g => {
        g.clear();
        g.roundRect(-12, -8, 27, 16, 5).fill({ color: 0x091326, alpha: 0.96 });
        g.roundRect(-12, -8, 27, 16, 5).stroke({ color: selected ? 0xffffff : visual.color, width: 1.4, alpha: 0.98 });
        const shown = Math.min(level, 3);
        for (let i = 0; i < shown; i++) g.circle(-5 + i * 8, 0, 2).fill(0xffffff);
        if (level > 3) g.circle(9, 0, 2).fill(visual.color);
      }} />}
  </>;
}

function PlotNode({ plot, selected, activeZone, onSelect }: { plot: Plot; selected: boolean; activeZone: ZoneId | null; onSelect: () => void }) {
  return <>
    <Tile plot={plot} selected={selected} activeZone={activeZone} onSelect={onSelect} />
    {plot.buildingType && <BuildingSprite plot={plot} activeZone={activeZone} selected={selected} />}
  </>;
}
function BatuMarker({ avatar }: { avatar: Avatar | null }) {
  const character = useRef<Container>(null);
  const phase = useRef(0);
  const idle = useRef(0);
  const wasNear = useRef(false);
  const route = [
    { from: [10, 5], to: [9, 5] },
    { from: [9, 5], to: [9, 5] },
    { from: [9, 5], to: [10, 5] },
    { from: [10, 5], to: [10, 5] },
    { from: [10, 5], to: [11, 5] },
    { from: [11, 5], to: [11, 5] },
    { from: [11, 5], to: [10, 5] },
    { from: [10, 5], to: [10, 5] }
  ] as const;
  useTick(ticker => {
    phase.current += ticker.deltaTime;
    const segmentDuration = 105;
    const cycle = segmentDuration * route.length;
    const frame = phase.current % cycle;
    const segmentIndex = Math.floor(frame / segmentDuration);
    const progress = (frame % segmentDuration) / segmentDuration;
    const segment = route[segmentIndex];
    const moving = segment.from[0] !== segment.to[0] || segment.from[1] !== segment.to[1];
    const eased = progress * progress * (3 - 2 * progress);
    const gx = segment.from[0] + (segment.to[0] - segment.from[0]) * eased;
    const gy = segment.from[1] + (segment.to[1] - segment.from[1]) * eased;
    const point = gridToScreen(gx, gy);
    const near = !!avatar && Math.abs(avatar.gridX - gx) + Math.abs(avatar.gridY - gy) <= 1.25;
    if (near && !wasNear.current) window.dispatchEvent(new Event("neon:batu-nearby"));
    wasNear.current = near;
    idle.current += ticker.deltaTime * (moving ? 0.12 : 0.035);
    if (character.current) {
      character.current.x = point.x + 270;
      character.current.y = point.y + 81 + Math.sin(idle.current) * (moving ? 1.1 : 1.8);
      character.current.rotation = moving ? Math.sin(progress * Math.PI * 2) * 0.035 : 0;
    }
  });
  const p = gridToScreen(10, 5);
  return <pixiContainer ref={character} x={p.x + 270} y={p.y + 81}
    eventMode="static" cursor="pointer" onPointerTap={() => window.dispatchEvent(new Event("neon:batu-interact"))}>
    <pixiGraphics draw={g => {
      g.clear();
      g.ellipse(0, 8, 17, 5).fill({ color: 0x020817, alpha: 0.78 });
      g.ellipse(0, 7, 12, 2.5).fill({ color: 0xffb45e, alpha: 0.25 });
      g.roundRect(-8, -7, 6, 13, 2).fill({ color: 0x18243a });
      g.roundRect(2, -7, 6, 13, 2).fill({ color: 0x18243a });
      g.roundRect(-9, 3, 8, 3, 1.5).fill({ color: 0x080e1b });
      g.roundRect(1, 3, 8, 3, 1.5).fill({ color: 0x080e1b });
      g.roundRect(-9, -31, 18, 27, 5).fill({ color: 0x26344c });
      g.moveTo(-8, -27).lineTo(0, -20).lineTo(8, -27).stroke({ color: 0xf5bd68, width: 2 });
      g.moveTo(0, -20).lineTo(0, -5).stroke({ color: 0xf5bd68, width: 1.4 });
      g.moveTo(-7, -13).lineTo(7, -13).stroke({ color: 0x58f5ff, width: 1.2 });
      g.roundRect(-10, -28, 4, 17, 2).fill({ color: 0x34445d });
      g.roundRect(6, -28, 4, 17, 2).fill({ color: 0x34445d });
      g.circle(-8, -9, 2.5).fill({ color: 0xe8b58e });
      g.roundRect(5, -20, 12, 10, 2).fill({ color: 0x07111f });
      g.roundRect(6.5, -18.5, 9, 7).fill({ color: 0x58f5ff, alpha: 0.82 });
      g.moveTo(8, -16).lineTo(14, -16).stroke({ color: 0xffffff, width: 0.8 });
      g.moveTo(8, -14).lineTo(12, -14).stroke({ color: 0x9b5de5, width: 1 });
      g.roundRect(-3, -36, 6, 6, 2).fill({ color: 0xd9a77f });
      g.circle(0, -42, 8).fill({ color: 0xe8b58e });
      g.arc(0, -44, 8.5, Math.PI, Math.PI * 2).fill({ color: 0x211d2c });
      g.roundRect(-7, -48, 14, 5, 2).fill({ color: 0x211d2c });
      g.roundRect(-8, -44, 16, 4, 1.8).fill({ color: 0x101b2c });
      g.roundRect(-6.5, -43.3, 5.5, 2.5, 1).fill({ color: 0xffc85c });
      g.roundRect(1, -43.3, 5.5, 2.5, 1).fill({ color: 0xffc85c });
      g.moveTo(-1, -42).lineTo(1, -42).stroke({ color: 0xffffff, width: 0.9 });
      g.circle(-7, -28, 2).fill({ color: 0xffd166 });
      g.roundRect(-13, -60, 26, 9, 4).fill({ color: 0x121d32, alpha: 0.94 });
      g.roundRect(-10, -57, 20, 2, 1).fill({ color: 0xffc85c });
      g.circle(0, -56, 1.6).fill({ color: 0x58f5ff });
    }} />
  </pixiContainer>;
}
type LogisticsTransfer = LogisticsSnapshot["transfers"][number];

function logisticsRoute(transfer: LogisticsTransfer) {
  const depot = { x: transfer.depotGridX ?? 10, y: transfer.depotGridY ?? 0 };
  const destination = { x: transfer.gridX, y: transfer.gridY };
  const outbound = [depot, { x: 10, y: 5 }, { x: destination.x, y: 5 }, destination]
    .filter((point, index, points) => index === 0 || point.x !== points[index - 1].x || point.y !== points[index - 1].y);
  return transfer.direction === "TO_BUSINESS" ? outbound : [...outbound].reverse();
}

function RoadSegmentMarker({ road }: { road: LogisticsRoad }) {
  const point = gridToScreen(road.gridX, road.gridY);
  return <pixiContainer x={point.x + 270} y={point.y + 81}>
    <pixiGraphics draw={g => {
      g.clear();
      g.roundRect(-13, -5, 26, 10, 3).fill({ color: 0x061321, alpha: 0.94 }).stroke({ color: 0x00f5d4, width: 1.4, alpha: 0.9 });
      g.moveTo(-8, 0).lineTo(8, 0).stroke({ color: 0xc8fff8, width: 1.4, alpha: 0.8 });
      g.circle(0, -7, 2 + road.level * 0.35).fill({ color: 0xf5d76e, alpha: 0.9 });
    }} />
  </pixiContainer>;
}

function ServiceStationMarker({ station }: { station: LogisticsServiceStation }) {
  const point = gridToScreen(station.gridX, station.gridY);
  const energy = station.stationType === "ENERGY";
  const accent = energy ? 0x00f5d4 : 0xf15bb5;
  return <pixiContainer x={point.x + 270} y={point.y + 81}>
    <pixiGraphics draw={g => {
      g.clear();
      g.circle(0, 0, 12).fill({ color: 0x111a32, alpha: 0.96 }).stroke({ color: accent, width: 2, alpha: 0.95 });
      g.circle(0, 0, 7).stroke({ color: 0xe9faff, width: 1, alpha: 0.8 });
      if (energy) {
        g.moveTo(2, -7).lineTo(-3, 1).lineTo(1, 1).lineTo(-2, 7).lineTo(5, -2).lineTo(1, -2).closePath().fill({ color: accent });
      } else {
        g.roundRect(-4, -5, 8, 10, 2).stroke({ color: accent, width: 1.6 });
        g.moveTo(4, -3).lineTo(7, -3).lineTo(7, 3).stroke({ color: accent, width: 1.4 });
        g.circle(0, 1, 1.5).fill({ color: accent });
      }
      g.circle(0, -15, 2).fill({ color: station.isOwn ? 0xf5d76e : accent, alpha: 0.95 });
    }} />
  </pixiContainer>;
}
function RepairWorkshopMarker({ workshop }: { workshop: LogisticsRepairWorkshop }) {
  const point = gridToScreen(workshop.gridX, workshop.gridY);
  return <pixiContainer x={point.x + 270} y={point.y + 81}>
    <pixiGraphics draw={g => {
      g.clear();
      g.roundRect(-11, -9, 22, 18, 3).fill({ color: 0x17223b, alpha: 0.98 }).stroke({ color: 0xf5d76e, width: 2 });
      g.moveTo(-6, 0).lineTo(6, 0).stroke({ color: 0xf5d76e, width: 2.5 });
      g.moveTo(0, -6).lineTo(0, 6).stroke({ color: 0xe9faff, width: 2.5 });
      g.circle(0, -13, 2).fill({ color: workshop.isOwn ? 0xf5d76e : 0x00f5d4 });
    }} />
  </pixiContainer>;
}

function DepotMarker({ depot }: { depot: LogisticsDepot }) {
  const point = gridToScreen(depot.gridX, depot.gridY);
  return <pixiContainer x={point.x + 270} y={point.y + 81}>
    <pixiGraphics draw={g => {
      g.clear();
      g.moveTo(-15, -3).lineTo(0, -13).lineTo(15, -3).lineTo(15, 7).lineTo(-15, 7).closePath()
        .fill({ color: 0x142b43, alpha: 0.98 }).stroke({ color: 0xf5d76e, width: 1.6, alpha: 0.95 });
      g.rect(-10, -1, 20, 8).fill({ color: 0x071321 });
      g.rect(-4, -8, 8, 6).fill({ color: 0x00f5d4, alpha: 0.9 });
      g.circle(0, -15, 2 + depot.level * 0.4).fill({ color: 0xf5d76e, alpha: 0.95 });
      g.moveTo(-18, 9).lineTo(18, 9).stroke({ color: 0xf5d76e, width: 1.2, alpha: 0.75 });
    }} />
  </pixiContainer>;
}

function LogisticsRouteOverlay({ transfers }: { transfers: LogisticsTransfer[] }) {
  return <pixiGraphics draw={g => {
    g.clear();
    for (const transfer of transfers) {
      if (transfer.status !== "IN_TRANSIT" || !transfer.vehicleId) continue;
      const route = logisticsRoute(transfer);
      const points = route.map(point => {
        const p = gridToScreen(point.x, point.y);
        return { x: p.x + 270, y: p.y + 81 };
      });
      if (points.length < 2) continue;
      g.moveTo(points[0].x, points[0].y);
      points.slice(1).forEach(point => g.lineTo(point.x, point.y));
      g.stroke({ color: 0x00f5d4, width: 5, alpha: 0.12 });
      g.moveTo(points[0].x, points[0].y);
      points.slice(1).forEach(point => g.lineTo(point.x, point.y));
      g.stroke({ color: 0x9cfaff, width: 1.2, alpha: 0.58 });
      const end = points[points.length - 1];
      g.circle(end.x, end.y, 4).fill({ color: 0x00f5d4, alpha: 0.78 });
    }
  }} />;
}

function LogisticsVehicleMarker({ transfer, vehicleCode }: { transfer: LogisticsSnapshot["transfers"][number]; vehicleCode: string }) {
  const marker = useRef<Container>(null);
  const phase = useRef(0);
  const route = logisticsRoute(transfer);
  const segments = route.slice(1).map((point, index) => {
    const previous = route[index];
    return { from: previous, to: point, length: Math.hypot(point.x - previous.x, point.y - previous.y) };
  });
  if (segments.length === 0 && route[0]) segments.push({ from: route[0], to: route[0], length: 0 });
  const routeLength = Math.max(0.0001, segments.reduce((sum, segment) => sum + segment.length, 0));
  useTick(ticker => {
    phase.current += ticker.deltaTime * 0.16;
    const duration = Math.max(1, transfer.arrivesAt - transfer.departureAt);
    let remaining = routeLength * Math.max(0, Math.min(1, (Date.now() - transfer.departureAt) / duration));
    let active = segments[segments.length - 1];
    let local = 1;
    for (const segment of segments) {
      active = segment;
      if (remaining <= segment.length) {
        local = segment.length > 0 ? remaining / segment.length : 1;
        break;
      }
      remaining -= segment.length;
    }
    const x = active.from.x + (active.to.x - active.from.x) * local;
    const y = active.from.y + (active.to.y - active.from.y) * local;
    const p = gridToScreen(x, y);
    if (marker.current) {
      marker.current.x = p.x + 270;
      marker.current.y = p.y + 81 - (vehicleCode === "DRONE" ? 17 + Math.sin(phase.current) * 3 : 0);
      marker.current.rotation = Math.atan2(active.to.y - active.from.y, active.to.x - active.from.x) * 0.08;
    }
  });
  const drone = vehicleCode === "DRONE";
  const truck = vehicleCode === "TRUCK";
  const body = drone ? 0x00f5d4 : truck ? 0xf15bb5 : 0x9b5de5;
  return <pixiContainer ref={marker} x={0} y={0}>
    <pixiGraphics draw={g => {
      g.clear();
      g.ellipse(0, drone ? 8 : 5, drone ? 10 : 13, 3).fill({ color: 0x020817, alpha: 0.65 });
      if (drone) {
        g.roundRect(-7, -4, 14, 8, 3).fill({ color: 0x14243a }).stroke({ color: body, width: 1.5 });
        g.moveTo(-13, -7).lineTo(-7, -4).moveTo(7, -4).lineTo(13, -7).stroke({ color: body, width: 1.5 });
        g.circle(-13, -7, 2).stroke({ color: 0x9cfaff, width: 1.2 });
        g.circle(13, -7, 2).stroke({ color: 0x9cfaff, width: 1.2 });
        g.roundRect(-3, -2, 6, 4, 1).fill({ color: 0xf5f7ff });
      } else {
        g.roundRect(-11, -9, 22, 12, 3).fill({ color: body }).stroke({ color: 0xf4fbff, width: 1, alpha: 0.85 });
        g.roundRect(-6, -7, 7, 5, 1).fill({ color: 0x071526 });
        g.roundRect(3, -7, 5, 5, 1).fill({ color: 0x071526 });
        g.circle(-7, 4, 3).fill({ color: 0x08111f }).stroke({ color: 0x9cfaff, width: 1 });
        g.circle(7, 4, 3).fill({ color: 0x08111f }).stroke({ color: 0x9cfaff, width: 1 });
        if (truck) g.roundRect(7, -8, 7, 10, 2).fill({ color: 0xf5bd68 });
      }
      g.circle(0, drone ? -7 : -11, 1.5).fill({ color: 0xffffff, alpha: 0.9 });
    }} />
  </pixiContainer>;
}

function AvatarMarker({ avatar, own }: { avatar: Avatar; own: boolean }) {
  const p = gridToScreen(avatar.gridX, avatar.gridY);
  const character = useRef<Container>(null);
  const leftArm = useRef<Container>(null), rightArm = useRef<Container>(null);
  const leftLeg = useRef<Container>(null), rightLeg = useRef<Container>(null);
  const phase = useRef((avatar.gridX * 7 + avatar.gridY * 11) % 20);
  useTick(ticker => {
    phase.current += ticker.deltaTime * (avatar.moving ? 0.42 : 0.045);
    const gait = avatar.moving ? Math.sin(phase.current) : 0;
    if (character.current) {
      character.current.y = p.y + 81 + Math.sin(phase.current) * (avatar.moving ? 2.2 : 0.7);
      character.current.rotation = (avatar.facing === "east" ? 0.045 : avatar.facing === "west" ? -0.045 : 0) + (avatar.moving ? Math.cos(phase.current) * 0.025 : 0);
    }
    if (leftArm.current) leftArm.current.rotation = gait * 0.48;
    if (rightArm.current) rightArm.current.rotation = -gait * 0.48;
    if (leftLeg.current) leftLeg.current.rotation = -gait * 0.38;
    if (rightLeg.current) rightLeg.current.rotation = gait * 0.38;
  });
  const coat = own ? 0x087f91 : 0x8b376e;
  const trim = own ? 0x58f5ff : 0xff72c6;
  const dark = 0x111a2c;
  return <pixiContainer ref={character} x={p.x + 270} y={p.y + 81}>
    <pixiGraphics draw={g => {
      g.clear();
      // Ground contact and soft neon footprint.
      g.ellipse(0, 7, 13, 4).fill({ color: 0x020817, alpha: 0.76 });
      g.ellipse(0, 6, 9, 2.2).fill({ color: trim, alpha: 0.18 });
      // Backpack, shoulder and coat silhouette.
      g.roundRect(5, -25, 7, 17, 3).fill({ color: 0x202b43 });
      g.roundRect(7, -22, 4, 7, 1.5).fill({ color: trim, alpha: 0.8 });
      g.roundRect(-7, -25, 14, 20, 4).fill({ color: coat });
      g.moveTo(-6, -23).lineTo(0, -18).lineTo(6, -23).stroke({ color: trim, width: 1.2 });
      g.moveTo(0, -18).lineTo(0, -6).stroke({ color: 0xd6faff, width: 1, alpha: 0.9 });
      g.roundRect(-7, -12, 14, 3, 1).fill({ color: dark });
      g.roundRect(-2, -13, 4, 4, 1).fill({ color: trim });
      // Neck, face and hair.
      g.roundRect(-3, -30, 6, 5, 2).fill({ color: 0xdcae91 });
      g.circle(0, -34, 7).fill({ color: 0xe8b99b });
      g.arc(0, -36, 7.2, Math.PI, Math.PI * 2).fill({ color: own ? 0x202338 : 0x31213a });
      g.roundRect(-7, -38, 14, 4, 2).fill({ color: own ? 0x202338 : 0x31213a });
      // Visor glasses and bright lens.
      g.roundRect(-6, -36, 12, 3.2, 1.4).fill({ color: 0x07111f });
      g.roundRect(-5, -35.5, 4, 2, 0.7).fill({ color: trim, alpha: 0.95 });
      g.roundRect(1, -35.5, 4, 2, 0.7).fill({ color: trim, alpha: 0.95 });
      g.moveTo(-1, -34.5).lineTo(1, -34.5).stroke({ color: 0xd7ffff, width: 0.8 });
      // Collar and a tiny identity light.
      g.moveTo(-4, -28).lineTo(0, -24).lineTo(4, -28).stroke({ color: 0xe9fbff, width: 1.3 });
      g.circle(0, -16, 1.5).fill({ color: trim });
      if (own) {
        g.circle(0, -34, 9.5).stroke({ color: trim, width: 1.2, alpha: 0.85 });
        g.circle(0, -34, 12).stroke({ color: trim, width: 0.8, alpha: 0.28 });
      }
    }} />
    <pixiContainer ref={leftLeg} x={-4} y={-5}>
      <pixiGraphics draw={g => { g.clear(); g.roundRect(-2.5, 0, 5, 10, 2).fill({ color: dark }); g.roundRect(-3.5, 7, 7, 3, 1.5).fill({ color: 0x050a14 }); g.moveTo(-2, 5).lineTo(2, 5).stroke({ color: trim, width: 1.1 }); }} />
    </pixiContainer>
    <pixiContainer ref={rightLeg} x={4} y={-5}>
      <pixiGraphics draw={g => { g.clear(); g.roundRect(-2.5, 0, 5, 10, 2).fill({ color: dark }); g.roundRect(-3.5, 7, 7, 3, 1.5).fill({ color: 0x050a14 }); g.moveTo(-2, 5).lineTo(2, 5).stroke({ color: trim, width: 1.1 }); }} />
    </pixiContainer>
    <pixiContainer ref={leftArm} x={-7} y={-23}>
      <pixiGraphics draw={g => { g.clear(); g.roundRect(-3, 0, 6, 13, 2.5).fill({ color: coat }); g.circle(0, 13, 2.3).fill({ color: 0xdcae91 }); g.moveTo(-2, 9).lineTo(2, 9).stroke({ color: trim, width: 1.4 }); }} />
    </pixiContainer>
    <pixiContainer ref={rightArm} x={7} y={-23}>
      <pixiGraphics draw={g => { g.clear(); g.roundRect(-3, 0, 6, 13, 2.5).fill({ color: coat }); g.circle(0, 13, 2.3).fill({ color: 0xdcae91 }); g.moveTo(-2, 9).lineTo(2, 9).stroke({ color: trim, width: 1.4 }); }} />
    </pixiContainer>
  </pixiContainer>;
}
export default function App() {
  const [plots, setPlots] = useState<Plot[]>([]);
  const [buildingCatalog, setBuildingCatalog] = useState<BuildingCatalogItem[]>(DEMO_MODE ? demoBuildingCatalog : []);
  const [buildingBusy, setBuildingBusy] = useState(false);
  const [selected, setSelected] = useState<Plot | null>(null);
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("neon-token"));
  const [message, setMessage] = useState("Подключение к городу…");
  const [balance, setBalance] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);
  const [showPrologue, setShowPrologue] = useState(() => localStorage.getItem("neon-city-prologue-v1") !== "seen");
  const [avatar, setAvatar] = useState<Avatar | null>(null);
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const [activeZone, setActiveZone] = useState<ZoneId | null>(null);
  const [achievements, setAchievements] = useState<string[]>(() => DEMO_MODE ? readDemoSave().achievements ?? [] : []);
  const [quests, setQuests] = useState<QuestProgress[]>([]);
  const [dailyMissions, setDailyMissions] = useState<DailyMissionProgress[]>([]);
  const [cityEvent, setCityEvent] = useState<CityEventProgress | null>(null);
  const [cityEventHistory, setCityEventHistory] = useState<CityEventHistoryItem[]>([]);
  const [economy, setEconomy] = useState<EconomySnapshot | null>(null);
  const [productionData, setProductionData] = useState<ProductionSnapshot | null>(null);
  const [productionBusy, setProductionBusy] = useState(false);
  const [logisticsData, setLogisticsData] = useState<LogisticsSnapshot | null>(null);
  const [logisticsBusinessId, setLogisticsBusinessId] = useState("");
  const [logisticsDirection, setLogisticsDirection] = useState<"TO_BUSINESS" | "TO_CENTRAL">("TO_BUSINESS");
  const [logisticsVehicleId, setLogisticsVehicleId] = useState("");
  const [vehiclePurchaseBusy, setVehiclePurchaseBusy] = useState(false);
  const [vehicleAssignBusy, setVehicleAssignBusy] = useState<string | null>(null);
  const [vehicleRepairBusy, setVehicleRepairBusy] = useState<string | null>(null);
  const [vehicleRepairRequest, setVehicleRepairRequest] = useState<{vehicleId:string;key:string} | null>(null);
  const [vehicleRefuelBusy, setVehicleRefuelBusy] = useState<string | null>(null);
  const [vehicleRefuelRequest, setVehicleRefuelRequest] = useState<{vehicleId:string;key:string} | null>(null);
  const [roadBuildBusy, setRoadBuildBusy] = useState(false);
  const [depotBuildBusy, setDepotBuildBusy] = useState(false);
  const [depotBuildRequest, setDepotBuildRequest] = useState<{plotId:string;key:string} | null>(null);
  const [stationBuildBusy, setStationBuildBusy] = useState(false);
  const [stationBuildRequest, setStationBuildRequest] = useState<{plotId:string;stationType:"ENERGY"|"FUEL";key:string} | null>(null);
  const [repairWorkshopBuildBusy, setRepairWorkshopBuildBusy] = useState(false);
  const [repairWorkshopBuildRequest, setRepairWorkshopBuildRequest] = useState<{plotId:string;key:string} | null>(null);
  const [repairWorkshopRestockBusy, setRepairWorkshopRestockBusy] = useState<string | null>(null);
  const [repairWorkshopServiceBusy, setRepairWorkshopServiceBusy] = useState<string | null>(null);
  const [stationRestockBusy, setStationRestockBusy] = useState<string | null>(null);
  const [stationServiceBusy, setStationServiceBusy] = useState<string | null>(null);
  const [depotUpgradeBusy, setDepotUpgradeBusy] = useState<string | null>(null);
  const [depotUpgradeRequest, setDepotUpgradeRequest] = useState<{depotId:string;key:string} | null>(null);
  const [roadBuildRequest, setRoadBuildRequest] = useState<{plotId:string;key:string} | null>(null);
  const [roadUpgradeBusy, setRoadUpgradeBusy] = useState<string | null>(null);
  const [roadUpgradeRequest, setRoadUpgradeRequest] = useState<{roadId:string;key:string} | null>(null);
  const [vehiclePurchaseRequest, setVehiclePurchaseRequest] = useState<{code:string;key:string} | null>(null);
  const [logisticsResourceCode, setLogisticsResourceCode] = useState("METAL");
  const [logisticsQuantity, setLogisticsQuantity] = useState("10");
  const [logisticsBusy, setLogisticsBusy] = useState(false);
  const [logisticsRequestKey, setLogisticsRequestKey] = useState("");
  const [automationRecipes, setAutomationRecipes] = useState<Record<string, string>>({});
  const [upgradingBuilding, setUpgradingBuilding] = useState<string | null>(null);
  const [upgradingWarehouse, setUpgradingWarehouse] = useState(false);
  const [marketResource, setMarketResource] = useState("METAL");
  const [marketData, setMarketData] = useState<MarketSnapshot | null>(null);
  const [marketSide, setMarketSide] = useState<"BUY" | "SELL">("BUY");
  const [marketPrice, setMarketPrice] = useState("100");
  const [marketQuantity, setMarketQuantity] = useState("1");
  const [marketBusy, setMarketBusy] = useState(false);
  const marketRequestKey = useRef<string | null>(null);
  const [contractsData, setContractsData] = useState<ContractsSnapshot | null>(null);
  const [contractResource, setContractResource] = useState("METAL");
  const [contractPrice, setContractPrice] = useState("100");
  const [contractQuantity, setContractQuantity] = useState("10");
  const [contractDuration, setContractDuration] = useState("3");
  const [contractBusy, setContractBusy] = useState(false);
  const contractRequestKey = useRef<string | null>(null);
  const [claimingMission, setClaimingMission] = useState<string | null>(null);
  const seenCityAnnouncements = useRef<Set<string> | null>(null);
  const moveLock = useRef(false);

  useEffect(() => {
    if (!DEMO_MODE) return;
    const save = readDemoSave();
    const ownAvatar = readDemoAvatar();
    setBalance(save.balance);
    setAvatar(ownAvatar);
    setAvatars([ownAvatar]);
    setPlots(demoPlots.map(plot => save.ownedPlotIds.includes(plot.id)
      ? { ...plot, status: "OWNED", ownerId: "demo-player", buildingType: save.buildings?.[plot.id] ?? null,
          buildingName: demoBuildingCatalog.find(item => item.type === save.buildings?.[plot.id])?.name ?? null, buildingLevel: save.buildings?.[plot.id] ? 1 : null } : plot));
    setBuildingCatalog(demoBuildingCatalog);
    setDailyMissions(toDailyMissionProgress(readDemoDailyState()));
    setCityEvent(toCityEventProgress(readDemoDailyState()));
    setQuests([
      { id: "first_steps", title: "Осмотреть Нео-Улус", description: "Отойдите от точки появления и исследуйте улицы.", progress: (save.achievements ?? []).includes("first_steps") ? 1 : 0, target: 1, completed: (save.achievements ?? []).includes("first_steps"), reward: 100 },
      { id: "land_owner", title: "Свой первый участок", description: "Приобретите свободную землю в городе.", progress: save.ownedPlotIds.length > 0 ? 1 : 0, target: 1, completed: save.ownedPlotIds.length > 0, reward: 250 },
      { id: "first_build", title: "Основание бизнеса", description: "Постройте первое здание на своей земле.", progress: Object.keys(save.buildings ?? {}).length > 0 ? 1 : 0, target: 1, completed: Object.keys(save.buildings ?? {}).length > 0, reward: 500 }
    ]);
    setMessage("Тестовый аккаунт · прогресс хранится в этом браузере");
  }, []);

  useEffect(() => {
    if (DEMO_MODE) return;
    const initData = (window as any).Telegram?.WebApp?.initData ?? "";
    if (token || !initData) return;
    let cancelled = false;
    fetch(`${API}/api/v1/auth/telegram`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData })
    }).then(async response => {
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Ошибка Telegram-авторизации");
      if (cancelled) return;
      sessionStorage.setItem("neon-token", data.data.accessToken);
      setToken(data.data.accessToken);
    }).catch(error => {
      if (!cancelled) setMessage(error instanceof Error ? error.message : "API недоступен");
    });
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    if (DEMO_MODE) return;
    if (!token) { setMessage("Откройте игру через Telegram Mini App"); return; }
    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([
      fetch(`${API}/api/v1/city/map`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить карту");
        return data;
      }),
      fetch(`${API}/api/v1/player/me`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить игрока");
        return data;
      }),
      fetch(`${API}/api/v1/catalog`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить каталог зданий");
        return data;
      }),
      fetch(`${API}/api/v1/player/achievements`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить достижения");
        return data;
      }).catch(() => ({ success: true, data: { achievements: [], balance: null } })),
      fetch(`${API}/api/v1/player/quests`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить задания");
        return data;
      }).catch(() => ({ success: true, data: { quests: [] } })),
      fetch(`${API}/api/v1/player/daily-missions`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить ежедневные миссии");
        return data;
      }).catch(() => ({ success: true, data: { missions: [] } })),
      fetch(`${API}/api/v1/city/events`, { headers }).then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Не удалось загрузить событие города");
        return data;
      }).catch(() => ({ success: true, data: { event: null } }))
    ]).then(([map, me, catalog, achievementData, questData, dailyData, eventData]) => {
      if (cancelled) return;
      setPlots(map.data.plots); setBalance(achievementData.data.balance ?? me.data.credits); setAchievements(achievementData.data.achievements.map((item: { code: string }) => item.code)); setQuests(questData.data.quests ?? []); setDailyMissions(dailyData.data.missions ?? []); setCityEvent(eventData.data ?? null); setAvatar(me.data.avatar);
      setBuildingCatalog((catalog.data.buildings ?? []).map((item: any) => {
        const config = JSON.parse(item.config_json ?? "{}");
        const economyConfig = JSON.parse(item.economy_json ?? "{}");
        return { type: item.type, name: item.name, baseCost: item.base_cost, maxLevel: item.max_level,
          category: config.category ?? "Бизнес", incomePerHour: economyConfig.incomePerHour ?? 0,
          upkeepPerHour: economyConfig.upkeepPerHour ?? 0, resourceCode: economyConfig.resourceCode ?? null,
          resourcePerHour: economyConfig.resourcePerHour ?? 0 };
      }));
      setAvatars(map.data.avatars ?? []);
      setMessage("NEON CENTRAL · общий город");
    }).catch(error => {
      if (!cancelled) {
        if (error instanceof Error && error.message === "UNAUTHORIZED") {
          sessionStorage.removeItem("neon-token"); setToken(null);
        }
        setMessage(error instanceof Error ? error.message : "Не удалось загрузить город");
      }
    });
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    if (DEMO_MODE || !token) return;
    let cancelled = false;
    let socket: WebSocket | null = null;
    async function connect() {
      const response = await fetch(`${API}/api/v1/realtime/ticket`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success || cancelled) return;
      const url = new URL(`${API}/api/v1/realtime/neon-central`, window.location.origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("ticket", result.data.ticket);
      socket = new WebSocket(url);
      socket.onmessage = event => {
        if (event.data === "pong") return;
        try {
          const payload = JSON.parse(event.data);
          if (payload.event === "avatar.moved" && payload.data) {
            const moved = payload.data as Avatar;
            setAvatars(current => [...current.filter(item => item.playerId !== moved.playerId), moved]);
            setAvatar(current => current?.playerId === moved.playerId ? moved : current);
          }
        } catch { /* ignore malformed realtime message */ }
      };
      const heartbeat = window.setInterval(() => {
        if (socket?.readyState === WebSocket.OPEN) socket.send("ping");
      }, 25000);
      socket.addEventListener("close", () => window.clearInterval(heartbeat), { once: true });
    }
    connect().catch(() => setMessage("Realtime временно недоступен · карта продолжает работать"));
    return () => { cancelled = true; socket?.close(); };
  }, [token]);

  const achievementCatalog = [
    { id: "first_steps", title: "Первый шаг", description: "Осмотреть улицы Нео-Улуса", reward: 100, icon: "👟" },
    { id: "land_owner", title: "Землевладелец", description: "Приобрести первый участок", reward: 250, icon: "🏡" },
    { id: "first_build", title: "Первый фундамент", description: "Построить первое здание", reward: 500, icon: "🏗️" }
  ];
  useEffect(() => {
    if (DEMO_MODE || !token) return;
    let cancelled = false;
    const headers = { Authorization: `Bearer ${token}` };
    const refreshCityEvent = async () => {
      try {
        const response = await fetch(`${API}/api/v1/city/events`, { headers });
        const result = await response.json();
        if (cancelled || !response.ok || !result.success) return;
        const data = result.data as CityEventProgress;
        const announcements = data.announcements ?? [];
        if (seenCityAnnouncements.current === null) {
          seenCityAnnouncements.current = new Set(announcements.map(item => `${data.date}:${item.milestone}`));
        } else {
          for (const item of announcements) {
            const key = `${data.date}:${item.milestone}`;
            if (seenCityAnnouncements.current.has(key)) continue;
            seenCityAnnouncements.current.add(key);
            window.dispatchEvent(new CustomEvent("neon:city-event-milestone", { detail: { milestone: item.milestone, title: data.title } }));
          }
        }
        setCityEvent(data);
      } catch { /* The last shared event snapshot remains visible during a network interruption. */ }
    };
    const refreshHistory = async () => {
      try {
        const response = await fetch(`${API}/api/v1/city/events/history`, { headers });
        const result = await response.json();
        if (!cancelled && response.ok && result.success) setCityEventHistory(result.data.events ?? []);
      } catch { /* Keep the last event archive snapshot. */ }
    };
    void refreshCityEvent();
    void refreshHistory();
    const interval = window.setInterval(() => { void refreshCityEvent(); void refreshHistory(); }, 15_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [token]);

  useEffect(() => {
    if (DEMO_MODE || !token) return;
    let cancelled = false;
    const refreshEconomy = async () => {
      try {
        const response = await fetch(`${API}/api/v1/player/economy`, { headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json();
        if (!cancelled && response.ok && result.success) {
          setEconomy(result.data as EconomySnapshot);
          setBalance(result.data.balance);
        }
      } catch { /* Keep the last authoritative economy snapshot during interruptions. */ }
    };
    void refreshEconomy();
    const interval = window.setInterval(() => { void refreshEconomy(); }, 60_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [token]);

  async function refreshMarket(resourceCode = marketResource) {
    if (DEMO_MODE || !token) return;
    try {
      const response = await fetch(`${API}/api/v1/market?resource=${encodeURIComponent(resourceCode)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code ?? "MARKET_UNAVAILABLE");
      setMarketData(result.data as MarketSnapshot);
      setBalance(result.data.balance);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось обновить рынок");
    }
  }

  useEffect(() => {
    if (DEMO_MODE || !token) return;
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${API}/api/v1/market?resource=${encodeURIComponent(marketResource)}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const result = await response.json();
        if (!cancelled && response.ok && result.success) setMarketData(result.data as MarketSnapshot);
      } catch { /* Keep the last market snapshot until the next refresh. */ }
    };
    void load();
    const interval = window.setInterval(() => { void load(); }, 20_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [token, marketResource]);

  async function upgradeBuilding(buildingId: string) {
    if (DEMO_MODE || !token || upgradingBuilding) return;
    setUpgradingBuilding(buildingId);
    try {
      const response = await fetch(`${API}/api/v1/buildings/${encodeURIComponent(buildingId)}/upgrade`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          INSUFFICIENT_FUNDS: "Недостаточно Credits для улучшения",
          BUILDING_MAX_LEVEL: "Здание уже достигло максимального уровня",
          BUILDING_INACTIVE: "Нельзя улучшить неработающее здание"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось улучшить здание");
      }
      setBalance(result.data.balance);
      setEconomy(current => current ? {
        ...current, balance: result.data.balance,
        buildings: current.buildings.map(building => building.id === buildingId
          ? { ...building, level: result.data.level, upgradeCost: result.data.nextUpgradeCost }
          : building)
      } : current);
      setPlots(current => current.map(plot => plot.id === economy?.buildings.find(building => building.id === buildingId)?.plotId
        ? { ...plot, buildingLevel: result.data.level } : plot));
      setMessage(`Улучшение завершено: ${result.data.buildingName}, уровень ${result.data.level}. Производительность +${result.data.productionSpeedBonusPercent}%.`);
      await refreshProduction();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка улучшения здания");
    } finally { setUpgradingBuilding(null); }
  }

  async function upgradeWarehouse() {
    if (DEMO_MODE || !token || upgradingWarehouse || !economy?.warehouse.upgradeCost) return;
    setUpgradingWarehouse(true);
    try {
      const response = await fetch(`${API}/api/v1/player/warehouse/upgrade`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          INSUFFICIENT_FUNDS: "Недостаточно Credits для расширения склада",
          WAREHOUSE_MAX_LEVEL: "Склад уже достиг максимального уровня"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось улучшить склад");
      }
      setBalance(result.data.balance);
      setEconomy(current => current ? {
        ...current, balance: result.data.balance,
        warehouse: { ...current.warehouse, level: result.data.level, capacity: result.data.capacity, upgradeCost: result.data.upgradeCost }
      } : current);
      setMessage(`Склад улучшен до уровня ${result.data.level}. Вместимость увеличена до ${result.data.capacity.toLocaleString("ru-RU")} единиц.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка улучшения склада");
    } finally { setUpgradingWarehouse(false); }
  }

  async function refreshEconomySnapshot() {
    if (DEMO_MODE || !token) return;
    try {
      const response = await fetch(`${API}/api/v1/player/economy`, { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok || !result.success) return;
      setEconomy(result.data as EconomySnapshot);
      setBalance(result.data.balance);
    } catch { /* Keep the last known warehouse and economy snapshot. */ }
  }

  async function refreshLogistics() {
    if (DEMO_MODE || !token) return;
    try {
      const response = await fetch(`${API}/api/v1/logistics`, { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code ?? "LOGISTICS_UNAVAILABLE");
      setLogisticsData(result.data as LogisticsSnapshot);
      if (result.data.businesses?.length) setLogisticsBusinessId(current => current || result.data.businesses[0].id);
      if (result.data.fleet) setLogisticsVehicleId(current => result.data.fleet.some((vehicle: LogisticsVehicle) => vehicle.id === current && vehicle.status === "AVAILABLE") ? current : result.data.fleet.find((vehicle: LogisticsVehicle) => vehicle.status === "AVAILABLE")?.id || "");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось обновить логистику");
    }
  }

  async function buildDepot(plotId: string) {
    if (DEMO_MODE || !token || depotBuildBusy) return;
    const request = depotBuildRequest?.plotId === plotId ? depotBuildRequest : { plotId, key: crypto.randomUUID() };
    setDepotBuildRequest(request); setDepotBuildBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/logistics/depots`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plotId, idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code === "INSUFFICIENT_FUNDS" ? "Недостаточно Credits для строительства депо" : result.error?.code ?? "Не удалось построить депо");
      setDepotBuildRequest(null); setMessage("Логистическое депо построено: автопарк получил 2 дополнительных места.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка строительства депо"); }
    finally { setDepotBuildBusy(false); }
  }

  async function buildServiceStation(plotId: string, stationType: "ENERGY" | "FUEL") {
    if (DEMO_MODE || !token || stationBuildBusy) return;
    const request = stationBuildRequest?.plotId === plotId && stationBuildRequest.stationType === stationType
      ? stationBuildRequest : { plotId, stationType, key: crypto.randomUUID() };
    setStationBuildRequest(request); setStationBuildBusy(true);
    try {
      const response = await fetch(API + "/api/v1/logistics/service-stations", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ plotId, stationType, idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code === "INSUFFICIENT_FUNDS_OR_SITE_CHANGED" ? "Недостаточно Credits или участок уже занят" : result.error?.code ?? "Не удалось построить станцию");
      setStationBuildRequest(null);
      setMessage(stationType === "ENERGY" ? "Зарядная станция построена. Пополните её запас ENERGY." : "Топливная станция построена. Закупите топливо для продажи.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка строительства станции"); }
    finally { setStationBuildBusy(false); }
  }

  async function restockServiceStation(station: LogisticsServiceStation) {
    if (DEMO_MODE || !token || stationRestockBusy) return;
    const availableSupply = station.stationType === "ENERGY" ? Math.max(0, (logisticsData?.centralInventory.find(item => item.code === "ENERGY")?.quantity ?? 0) - (logisticsData?.centralInventory.find(item => item.code === "ENERGY")?.reservedQuantity ?? 0)) : Math.max(0, Math.floor((balance ?? 0) / 4));
    const amount = Math.min(100, station.capacity - station.stock, availableSupply);
    if (amount <= 0) return;
    const key = crypto.randomUUID(); setStationRestockBusy(station.id);
    try {
      const response = await fetch(API + "/api/v1/logistics/service-stations/" + station.id + "/restock", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ amount, idempotencyKey: key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(
        result.error?.code === "INSUFFICIENT_ENERGY_OR_CAPACITY" ? "Недостаточно ENERGY на складе или нет места на станции" :
        result.error?.code === "INSUFFICIENT_FUNDS_OR_CAPACITY" ? "Недостаточно Credits или нет места на станции" :
        result.error?.code ?? "Не удалось пополнить запас станции"
      );
      setMessage("Запас станции пополнен на " + amount + " ед.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка пополнения станции"); }
    finally { setStationRestockBusy(null); }
  }

  async function buildRepairWorkshop(plotId: string) {
    if (DEMO_MODE || !token || repairWorkshopBuildBusy) return;
    const request = repairWorkshopBuildRequest?.plotId === plotId ? repairWorkshopBuildRequest : { plotId, key: crypto.randomUUID() };
    setRepairWorkshopBuildRequest(request); setRepairWorkshopBuildBusy(true);
    try {
      const response = await fetch(API + "/api/v1/logistics/repair-workshops", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ plotId, idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code === "INSUFFICIENT_FUNDS_OR_SITE_CHANGED" ? "Недостаточно Credits или участок уже занят" : result.error?.code ?? "Не удалось построить мастерскую");
      setRepairWorkshopBuildRequest(null);
      setMessage("Ремонтная мастерская построена. Пополните запас COMPONENTS.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка строительства мастерской"); }
    finally { setRepairWorkshopBuildBusy(false); }
  }

  async function restockRepairWorkshop(workshop: LogisticsRepairWorkshop) {
    if (DEMO_MODE || !token || repairWorkshopRestockBusy) return;
    const available = Math.max(0, (logisticsData?.centralInventory.find(item => item.code === "COMPONENTS")?.quantity ?? 0) - (logisticsData?.centralInventory.find(item => item.code === "COMPONENTS")?.reservedQuantity ?? 0));
    const amount = Math.min(50, workshop.componentCapacity - workshop.componentStock, available);
    if (amount <= 0) return;
    setRepairWorkshopRestockBusy(workshop.id);
    try {
      const response = await fetch(API + "/api/v1/logistics/repair-workshops/" + workshop.id + "/restock", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ amount, idempotencyKey: crypto.randomUUID() })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code === "INSUFFICIENT_COMPONENTS_OR_CAPACITY" ? "Недостаточно COMPONENTS или нет места на складе мастерской" : result.error?.code ?? "Не удалось пополнить мастерскую");
      setMessage("В мастерскую доставлено " + amount + " комплектующих.");
      await refreshLogistics();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка пополнения мастерской"); }
    finally { setRepairWorkshopRestockBusy(null); }
  }

  async function serviceRepairAtWorkshop(workshop: LogisticsRepairWorkshop, vehicle: LogisticsVehicle) {
    if (DEMO_MODE || !token || repairWorkshopServiceBusy) return;
    setRepairWorkshopServiceBusy(vehicle.id);
    try {
      const response = await fetch(API + "/api/v1/logistics/vehicles/" + vehicle.id + "/service-repair", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ workshopId: workshop.id, idempotencyKey: crypto.randomUUID() })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(
        result.error?.code === "WORKSHOP_OUT_OF_COMPONENTS" ? "В мастерской закончились комплектующие" :
        result.error?.code === "INSUFFICIENT_FUNDS_OR_VEHICLE_CHANGED" ? "Недостаточно Credits или состояние транспорта изменилось" :
        result.error?.code === "VEHICLE_IN_SERVICE" ? "Транспорт ещё находится в рейсе" :
        result.error?.code ?? "Не удалось отремонтировать транспорт"
      );
      setMessage("Мастерская восстановила " + result.data.restoredCondition + " пунктов состояния. Оплата " + result.data.totalPrice.toLocaleString("ru-RU") + " CR, владельцу начислено " + result.data.ownerPayout.toLocaleString("ru-RU") + " CR.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка ремонта в мастерской"); }
    finally { setRepairWorkshopServiceBusy(null); }
  }

  async function serviceRefuelAtStation(station: LogisticsServiceStation, vehicle: LogisticsVehicle) {
    if (DEMO_MODE || !token || stationServiceBusy) return;
    setStationServiceBusy(vehicle.id);
    try {
      const response = await fetch(API + "/api/v1/logistics/vehicles/" + vehicle.id + "/service-refuel", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ stationId: station.id, idempotencyKey: crypto.randomUUID() })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(
        result.error?.code === "STATION_OUT_OF_STOCK" ? "На станции закончился запас" :
        result.error?.code === "VEHICLE_TANK_FULL" ? "Бак уже заполнен" :
        result.error?.code === "STATION_STOCK_FUNDS_OR_VEHICLE_CHANGED" ? "Запас станции, баланс или состояние транспорта изменились" :
        result.error?.code ?? "Не удалось обслужить транспорт"
      );
      setMessage("Обслуживание завершено: +" + result.data.amount + " ед. за " + result.data.totalPrice + " CR. Владельцу станции начислено " + result.data.ownerPayout + " CR.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка обслуживания транспорта"); }
    finally { setStationServiceBusy(null); }
  }

  async function upgradeDepot(depotId: string) {
    if (DEMO_MODE || !token || depotUpgradeBusy) return;
    const request = depotUpgradeRequest?.depotId === depotId ? depotUpgradeRequest : { depotId, key: crypto.randomUUID() };
    setDepotUpgradeRequest(request); setDepotUpgradeBusy(depotId);
    try {
      const response = await fetch(`${API}/api/v1/logistics/depots/${depotId}/upgrade`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code === "DEPOT_MAX_LEVEL" ? "Депо уже максимального уровня" : result.error?.code === "INSUFFICIENT_FUNDS_OR_DEPOT_CHANGED" ? "Недостаточно Credits или депо уже обновлено" : result.error?.code ?? "Не удалось улучшить депо");
      setDepotUpgradeRequest(null); setMessage(`Депо улучшено до уровня ${result.data.level}: парковка расширена.`);
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ошибка улучшения депо"); }
    finally { setDepotUpgradeBusy(null); }
  }

  async function buildRoad(plotId: string) {
    if (DEMO_MODE || !token || roadBuildBusy) return;
    const request = roadBuildRequest?.plotId === plotId ? roadBuildRequest : { plotId, key: crypto.randomUUID() };
    setRoadBuildRequest(request);
    setRoadBuildBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/logistics/roads`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plotId, idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const code = result.error?.code;
        throw new Error(code === "INSUFFICIENT_FUNDS" ? "Недостаточно Credits для строительства дороги" :
          code === "ROAD_SITE_UNAVAILABLE" ? "Участок уже занят или больше не принадлежит вам" : code ?? "Не удалось построить дорогу");
      }
      setRoadBuildRequest(null);
      setMessage("Дорожный сегмент построен. Он улучшает маршруты грузоперевозок.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка строительства дороги");
    } finally { setRoadBuildBusy(false); }
  }

  async function upgradeRoad(roadId: string) {
    if (DEMO_MODE || !token || roadUpgradeBusy) return;
    const request = roadUpgradeRequest?.roadId === roadId ? roadUpgradeRequest : { roadId, key: crypto.randomUUID() };
    setRoadUpgradeRequest(request);
    setRoadUpgradeBusy(roadId);
    try {
      const response = await fetch(`${API}/api/v1/logistics/roads/${roadId}/upgrade`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const code = result.error?.code;
        throw new Error(code === "ROAD_MAX_LEVEL" ? "Дорога уже достигла максимального уровня" :
          code === "ROAD_NOT_FOUND" ? "Дорожный сегмент не найден" :
          code === "INSUFFICIENT_FUNDS_OR_ROAD_CHANGED" ? "Недостаточно Credits или дорога уже обновлена" : code ?? "Не удалось улучшить дорогу");
      }
      setRoadUpgradeRequest(null);
      setMessage(`Дорога улучшена до уровня ${result.data.level}.`);
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка улучшения дороги");
    } finally { setRoadUpgradeBusy(null); }
  }

  async function purchaseLogisticsVehicle(vehicleCode: string) {
    if (DEMO_MODE || !token || vehiclePurchaseBusy) return;
    const request = vehiclePurchaseRequest?.code === vehicleCode
      ? vehiclePurchaseRequest : { code: vehicleCode, key: crypto.randomUUID() };
    setVehiclePurchaseRequest(request);
    setVehiclePurchaseBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/logistics/vehicles`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ vehicleCode, idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code === "VEHICLE_PARKING_FULL" ? "Нет свободных парковочных мест. Постройте или улучшите депо." : result.error?.code === "INSUFFICIENT_FUNDS" ? "Недостаточно Credits для покупки транспорта" : result.error?.code ?? "Не удалось купить транспорт");
      setVehiclePurchaseRequest(null);
      setLogisticsVehicleId(result.data.vehicleId);
      setMessage("Транспорт приобретён и готов к рейсам.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка покупки транспорта");
    } finally { setVehiclePurchaseBusy(false); }
  }

  async function refuelLogisticsVehicle(vehicleId: string) {
    if (DEMO_MODE || !token || vehicleRefuelBusy) return;
    const request = vehicleRefuelRequest?.vehicleId === vehicleId ? vehicleRefuelRequest : { vehicleId, key: crypto.randomUUID() };
    setVehicleRefuelRequest(request); setVehicleRefuelBusy(vehicleId);
    try {
      const response = await fetch(API + "/api/v1/logistics/vehicles/" + vehicleId + "/refuel", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(
        result.error?.code === "INSUFFICIENT_ENERGY" ? "На центральном складе недостаточно ENERGY для зарядки" :
        result.error?.code === "INSUFFICIENT_FUNDS" ? "Недостаточно Credits для покупки топлива" :
        result.error?.code === "VEHICLE_IN_SERVICE" ? "Нельзя заправлять транспорт во время рейса" :
        result.error?.code ?? "Не удалось заправить транспорт"
      );
      setVehicleRefuelRequest(null);
      setMessage(result.data.amount > 0 ? "Заправка завершена: +" + result.data.amount + " ед. " + (result.data.fuelType === "ENERGY" ? "ENERGY" : "топлива") + "." : "Бак уже полный.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка заправки транспорта");
    } finally { setVehicleRefuelBusy(null); }
  }

  async function repairLogisticsVehicle(vehicleId: string) {
    if (DEMO_MODE || !token || vehicleRepairBusy) return;
    const request = vehicleRepairRequest?.vehicleId === vehicleId ? vehicleRepairRequest : { vehicleId, key: crypto.randomUUID() };
    setVehicleRepairRequest(request); setVehicleRepairBusy(vehicleId);
    try {
      const response = await fetch(`${API}/api/v1/logistics/vehicles/${vehicleId}/repair`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: request.key })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(
        result.error?.code === "INSUFFICIENT_FUNDS" ? "Недостаточно Credits для ремонта" :
        result.error?.code === "VEHICLE_IN_SERVICE" ? "Нельзя ремонтировать транспорт во время рейса" :
        result.error?.code ?? "Не удалось отремонтировать транспорт"
      );
      setVehicleRepairRequest(null);
      setMessage(result.data.cost > 0 ? `Транспорт отремонтирован за ${result.data.cost.toLocaleString("ru-RU")} CR.` : "Транспорт уже полностью исправен.");
      await Promise.all([refreshLogistics(), refreshEconomySnapshot()]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка ремонта транспорта");
    } finally { setVehicleRepairBusy(null); }
  }

  async function assignVehicleToDepot(vehicleId: string, depotId: string) {
    if (DEMO_MODE || !token || vehicleAssignBusy) return;
    setVehicleAssignBusy(vehicleId);
    try {
      const response = await fetch(`${API}/api/v1/logistics/vehicles/${vehicleId}/assign`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ depotId })
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(
        result.error?.code === "DEPOT_PARKING_FULL" ? "В этом депо нет свободных мест" :
        result.error?.code === "VEHICLE_IN_SERVICE" ? "Нельзя переместить транспорт во время рейса" :
        result.error?.code ?? "Не удалось закрепить транспорт за депо"
      );
      setMessage("Транспорт закреплён за выбранным депо.");
      await refreshLogistics();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка назначения транспорта");
    } finally { setVehicleAssignBusy(null); }
  }

  async function dispatchLogisticsTransfer() {
    if (DEMO_MODE || !token || logisticsBusy || !logisticsBusinessId || !logisticsVehicleId) return;
    const quantity = Number(logisticsQuantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1) {
      setMessage("Укажите целое количество ресурсов для перевозки");
      return;
    }
    const requestKey = logisticsRequestKey || crypto.randomUUID();
    setLogisticsRequestKey(requestKey);
    setLogisticsBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/logistics/transfers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: logisticsBusinessId, vehicleId: logisticsVehicleId, resourceCode: logisticsResourceCode, quantity,
          direction: logisticsDirection, idempotencyKey: requestKey
        })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          INSUFFICIENT_CENTRAL_STOCK: "На центральном складе недостаточно свободного ресурса",
          INSUFFICIENT_BUSINESS_STOCK: "На складе предприятия недостаточно свободного ресурса",
          IDEMPOTENCY_KEY_REUSED: "Ключ операции уже использован для другой перевозки",
          VEHICLE_UNAVAILABLE: "Выбранный транспорт уже занят или недоступен",
          VEHICLE_NEEDS_REPAIR: "Транспорт полностью изношен. Сначала выполните ремонт.",
          VEHICLE_NEEDS_REFUEL: "Недостаточно энергии или топлива для рейса. Заправьте транспорт.",
          VEHICLE_CAPACITY_EXCEEDED: `Груз превышает вместимость транспорта (${result.error?.capacity ?? 0})`,
          INSUFFICIENT_FUNDS: "Недостаточно Credits для оплаты перевозки",
          BUSINESS_NOT_FOUND: "Предприятие не найдено",
          BUILDING_INACTIVE: "Предприятие временно не работает"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось отправить груз");
      }
      setLogisticsRequestKey("");
      setMessage(`Груз отправлен транспортом. Прибытие примерно через ${Math.ceil(result.data.travelSeconds / 60)} мин. Стоимость: ${result.data.fee} CR.`);
      await Promise.all([refreshLogistics(), refreshProduction(), refreshEconomySnapshot()]);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка отправки груза");
    } finally { setLogisticsBusy(false); }
  }

  async function refreshProduction() {
    if (DEMO_MODE || !token) return;
    try {
      const response = await fetch(`${API}/api/v1/production`, { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code ?? "PRODUCTION_UNAVAILABLE");
      setProductionData(result.data as ProductionSnapshot);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось обновить производство");
    }
  }

  useEffect(() => {
    if (DEMO_MODE || !token) return;
    void refreshLogistics();
    const interval = window.setInterval(() => { void refreshLogistics(); }, 15_000);
    return () => window.clearInterval(interval);
  }, [token]);

  useEffect(() => {
    if (DEMO_MODE || !token) return;
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${API}/api/v1/production`, { headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json();
        if (!cancelled && response.ok && result.success) setProductionData(result.data as ProductionSnapshot);
      } catch { /* Keep the last production snapshot until the next refresh. */ }
    };
    void load();
    const interval = window.setInterval(() => { void load(); }, 15_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [token]);

  async function startProduction(businessId: string, recipeId: string) {
    if (DEMO_MODE || !token || productionBusy) return;
    setProductionBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/production/jobs`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, recipeId })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          INSUFFICIENT_INPUTS_OR_PRODUCTION_BUSY: "Недостаточно ресурсов на локальном складе предприятия или линия занята",
          RECIPE_NOT_AVAILABLE_FOR_BUILDING: "Этот рецепт недоступен для здания",
          BUILDING_INACTIVE: "Здание не работает"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось запустить производство");
      }
      setMessage("Производство запущено. Материалы списаны с локального склада предприятия.");
      await refreshProduction();
      await refreshLogistics();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка запуска производства");
    } finally { setProductionBusy(false); }
  }

  async function configureProductionAutomation(business: ProductionBusiness, enabled: boolean) {
    if (DEMO_MODE || !token || productionBusy) return;
    const recipeId = automationRecipes[business.id] ?? business.autoRecipeId ?? business.recipes[0]?.id ?? null;
    if (enabled && !recipeId) {
      setMessage("Сначала выберите рецепт для автоматической линии.");
      return;
    }
    setProductionBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/production/businesses/${encodeURIComponent(business.id)}/automation`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, recipeId })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          BUSINESS_NOT_FOUND: "Предприятие не найдено",
          BUILDING_INACTIVE: "Нельзя настроить автоматику неработающего здания",
          RECIPE_NOT_AVAILABLE_FOR_BUILDING: "Этот рецепт недоступен для предприятия"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось изменить автоматику");
      }
      setMessage(enabled ? "Автоматическая линия включена. Сервер будет запускать новые циклы при наличии ресурсов." : "Автоматическая линия выключена. Текущий цикл завершится.");
      await refreshProduction();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка настройки автоматики");
    } finally { setProductionBusy(false); }
  }

  async function collectProduction(jobId: string) {
    if (DEMO_MODE || !token || productionBusy) return;
    setProductionBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/production/jobs/${encodeURIComponent(jobId)}/collect`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          PRODUCTION_NOT_READY: "Производство ещё не завершено",
          PRODUCTION_ALREADY_COLLECTED: "Продукция уже получена",
          BUSINESS_STORAGE_FULL: "Локальный склад предприятия заполнен. Отправьте ресурсы на центральный склад.",
          WAREHOUSE_FULL: "На складе нет места для готовой продукции. Освободите место или улучшите склад."
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось получить продукцию");
      }
      setMessage(`Получено: ${result.data.quantity} ${result.data.outputCode}`);
      await refreshProduction();
      await refreshLogistics();
      await refreshEconomySnapshot();
      await refreshMarket();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка получения продукции");
    } finally { setProductionBusy(false); }
  }

  async function refreshContracts() {
    if (DEMO_MODE || !token) return;
    try {
      const response = await fetch(`${API}/api/v1/contracts`, { headers: { Authorization: `Bearer ${token}` } });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code ?? "CONTRACTS_UNAVAILABLE");
      setContractsData(result.data as ContractsSnapshot);
      setBalance(result.data.balance);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось обновить контракты");
    }
  }

  useEffect(() => {
    if (DEMO_MODE || !token) return;
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${API}/api/v1/contracts`, { headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json();
        if (!cancelled && response.ok && result.success) setContractsData(result.data as ContractsSnapshot);
      } catch { /* Retain the last snapshot and retry on the next refresh. */ }
    };
    void load();
    const interval = window.setInterval(() => { void load(); }, 30_000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [token]);

  async function createPlayerContract() {
    if (DEMO_MODE || !token || contractBusy) return;
    const unitPrice = Number(contractPrice), quantity = Number(contractQuantity), durationDays = Number(contractDuration);
    if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0
      || !Number.isSafeInteger(durationDays) || durationDays < 1 || durationDays > 7) {
      setMessage("Укажите корректные цену, количество и срок");
      return;
    }
    setContractBusy(true);
    const key = contractRequestKey.current ?? crypto.randomUUID();
    contractRequestKey.current = key;
    try {
      const response = await fetch(`${API}/api/v1/contracts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": key },
        body: JSON.stringify({ resourceCode: contractResource, unitPrice, quantity, durationDays })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          INSUFFICIENT_FUNDS: "Недостаточно Credits для обеспечения контракта",
          RESOURCE_NOT_FOUND: "Ресурс не найден",
          CONTRACT_VALUE_TOO_LARGE: "Сумма контракта слишком велика",
          IDEMPOTENCY_KEY_IN_PROGRESS: "Запрос ещё обрабатывается. Повторите через несколько секунд"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось создать контракт");
      }
      contractRequestKey.current = null;
      setMessage("Контракт опубликован. Средства зарезервированы до поставки или отмены.");
      await refreshContracts();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка создания контракта");
    } finally {
      setContractBusy(false);
    }
  }

  async function contractAction(contractId: string, action: "accept" | "deliver" | "cancel") {
    if (DEMO_MODE || !token || contractBusy) return;
    setContractBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/contracts/${encodeURIComponent(contractId)}/${action}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string,string> = {
          CONTRACT_NOT_ACCEPTABLE_OR_STOCK_LOW: "Контракт уже принят или на складе недостаточно свободного ресурса",
          CONTRACT_NOT_DELIVERABLE: "Контракт нельзя завершить",
          BUYER_WAREHOUSE_FULL: "Склад покупателя заполнен. Освободите место перед поставкой.",
          CONTRACT_NOT_CANCELLABLE: "Отменить этот контракт нельзя"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Операция с контрактом не выполнена");
      }
      const messages = { accept: "Контракт принят. Ресурсы зарезервированы.", deliver: "Поставка завершена. Оплата перечислена.", cancel: "Контракт отменён, резервы возвращены." };
      setMessage(messages[action]);
      await refreshContracts();
      await refreshMarket();
      if (action === "deliver") await refreshEconomySnapshot();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка операции с контрактом");
    } finally {
      setContractBusy(false);
    }
  }

  async function placeMarketOrder() {
    if (DEMO_MODE || !token || marketBusy) return;
    const price = Number(marketPrice), quantity = Number(marketQuantity);
    if (!Number.isSafeInteger(price) || price <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
      setMessage("Укажите целую положительную цену и количество");
      return;
    }
    setMarketBusy(true);
    const idempotencyKey = marketRequestKey.current ?? crypto.randomUUID();
    marketRequestKey.current = idempotencyKey;
    try {
      const response = await fetch(`${API}/api/v1/market/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({ side: marketSide, resourceCode: marketResource, price, quantity })
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const errors: Record<string, string> = {
          INSUFFICIENT_FUNDS: "Недостаточно Credits для резервирования покупки",
          INSUFFICIENT_RESOURCE_QUANTITY: "Недостаточно свободного ресурса на складе",
          RESOURCE_NOT_FOUND: "Ресурс не найден",
          INVALID_MARKET_ORDER: "Проверьте цену и количество"
        };
        throw new Error(errors[result.error?.code] ?? result.error?.code ?? "Не удалось выставить заявку");
      }
      setMessage(result.data.fills?.length ? `Сделка исполнена: ${result.data.fills.reduce((sum: number, fill: {quantity:number}) => sum + fill.quantity, 0)} ед.` : "Заявка размещена в книге ордеров");
      marketRequestKey.current = null;
      setBalance(result.data.balance);
      await refreshMarket();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка рынка");
    } finally {
      setMarketBusy(false);
    }
  }

  async function cancelMarketOrder(orderId: string) {
    if (DEMO_MODE || !token || marketBusy) return;
    setMarketBusy(true);
    try {
      const response = await fetch(`${API}/api/v1/market/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.code ?? "ORDER_CANCEL_FAILED");
      setMessage("Заявка отменена, остаток резерва возвращён");
      await refreshMarket();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось отменить заявку");
    } finally {
      setMarketBusy(false);
    }
  }

  async function refreshServerAchievements() {
    if (DEMO_MODE || !token) return;
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const response = await fetch(`${API}/api/v1/player/achievements`, { headers });
      const result = await response.json();
      if (response.ok && result.success) {
        setAchievements((result.data.achievements ?? []).map((item: { code: string }) => item.code));
        setBalance(result.data.balance);
      }
    } catch { /* Achievement storage may not be migrated yet. */ }
    try {
      const response = await fetch(`${API}/api/v1/player/quests`, { headers });
      const result = await response.json();
      if (response.ok && result.success) setQuests(result.data.quests ?? []);
    } catch { /* Keep the last known quest state if the service is temporarily unavailable. */ }
    try {
      const response = await fetch(`${API}/api/v1/player/daily-missions`, { headers });
      const result = await response.json();
      if (response.ok && result.success) setDailyMissions(result.data.missions ?? []);
    } catch { /* Daily mission status can be refreshed on the next action. */ }
    try {
      const response = await fetch(`${API}/api/v1/city/events`, { headers });
      const result = await response.json();
      if (response.ok && result.success) setCityEvent(result.data ?? null);
    } catch { /* Event state can be refreshed on the next action. */ }
  }

  async function claimDailyMission(code: string) {
    if (claimingMission) return;
    const isCityEvent = cityEvent?.code === code;
    const mission = dailyMissions.find(item => item.code === code) ?? (isCityEvent ? cityEvent : null);
    if (!mission || !mission.completed || mission.claimed) return;
    if (isCityEvent && (cityEvent.personalContribution < cityEvent.minContribution)) {
      setMessage("Чтобы получить награду, внесите вклад в общее событие");
      return;
    }
    setClaimingMission(code);
    try {
      if (DEMO_MODE) {
        const daily = readDemoDailyState();
        if (daily.claimed.includes(code)) return;
        daily.claimed = [...daily.claimed, code];
        saveDemoDailyState(daily);
        const save = readDemoSave();
        const next = { ...save, balance: save.balance + mission.reward };
        localStorage.setItem(DEMO_SAVE_KEY, JSON.stringify(next));
        setBalance(next.balance);
        setDailyMissions(toDailyMissionProgress(daily));
        setCityEvent(toCityEventProgress(daily));
        setMessage(`Контракт выполнен · +${mission.reward} Credits`);
        return;
      }
      if (!token) return;
      const response = await fetch(isCityEvent ? `${API}/api/v1/city/events/claim` : `${API}/api/v1/player/daily-missions/${code}/claim`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setMessage(result.error?.code === "DAILY_MISSION_NOT_COMPLETED" ? "Сначала выполните условие миссии" : result.error?.code === "CITY_EVENT_NOT_COMPLETED" ? "Город ещё не достиг общей цели" : result.error?.code === "CITY_EVENT_NO_CONTRIBUTION" ? "Сначала внесите личный вклад в событие" : result.error?.code ?? "Не удалось получить награду");
        return;
      }
      setBalance(result.data.balance);
      await refreshServerAchievements();
      setMessage(result.data.alreadyClaimed ? "Эта награда уже была получена" : `Награда получена · +${result.data.reward} Credits`);
    } catch {
      setMessage("Не удалось получить награду. Проверьте подключение и обновите миссии.");
    } finally {
      setClaimingMission(null);
    }
  }

  function unlockAchievement(id: string) {
    if (!DEMO_MODE) return;
    const save = readDemoSave();
    if ((save.achievements ?? []).includes(id)) return;
    const achievement = achievementCatalog.find(item => item.id === id);
    if (!achievement) return;
    const next = { ...save, balance: save.balance + achievement.reward, achievements: [...(save.achievements ?? []), id] };
    localStorage.setItem(DEMO_SAVE_KEY, JSON.stringify(next));
    setAchievements(next.achievements);
    setBalance(next.balance);
    setQuests(current => current.map(quest => quest.id === id ? { ...quest, progress: 1, completed: true } : quest));
    setMessage(`Достижение «${achievement.title}» · награда +${achievement.reward} Credits`);
  }

  async function moveAvatar(dx: number, dy: number) {
    if (!avatar || moveLock.current) return;
    const facing = dx < 0 ? "west" : dx > 0 ? "east" : dy < 0 ? "north" : "south";
    const next = { ...avatar, facing, gridX: avatar.gridX + dx, gridY: avatar.gridY + dy };
    if (next.gridX < 0 || next.gridY < 0 || next.gridX >= 20 || next.gridY >= 10) return;
    moveLock.current = true;
    try {
      if (DEMO_MODE) {
        const walking = { ...next, moving: true };
        localStorage.setItem(DEMO_AVATAR_KEY, JSON.stringify(next));
        const daily = readDemoDailyState(); daily.steps += 1; saveDemoDailyState(daily); setDailyMissions(toDailyMissionProgress(daily)); setCityEvent(toCityEventProgress(daily));
        unlockAchievement("first_steps");
        setAvatar(walking); setAvatars([walking]);
        window.setTimeout(() => {
          setAvatar(current => current?.playerId === walking.playerId ? { ...current, moving: false } : current);
          setAvatars(current => current.map(item => item.playerId === walking.playerId ? { ...item, moving: false } : item));
        }, 420);
      } else {
        if (!token) return;
        const response = await fetch(`${API}/api/v1/player/avatar/move`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ x: next.gridX, y: next.gridY })
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
          if (result.error?.code !== "MOVE_CONFLICT") setMessage(result.error?.code ?? "Перемещение недоступно");
          return;
        }
        void refreshServerAchievements();
        const moved = { ...(result.data as Avatar), facing, moving: true };
        setAvatar(moved);
        setAvatars(current => [...current.filter(item => item.playerId !== moved.playerId), moved]);
        window.setTimeout(() => {
          setAvatar(current => current?.playerId === moved.playerId ? { ...current, moving: false } : current);
          setAvatars(current => current.map(item => item.playerId === moved.playerId ? { ...item, moving: false } : item));
        }, 420);
      }
    } catch {
      setMessage("Не удалось переместить персонажа");
    } finally {
      window.setTimeout(() => { moveLock.current = false; }, 110);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(event.target.tagName)) return;
      const key = event.key.toLowerCase();
      const moves: Record<string, [number, number]> = {
        arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
        arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0]
      };
      const move = moves[key];
      if (!move) return;
      event.preventDefault();
      void moveAvatar(move[0], move[1]);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [avatar, token]);

  async function buyPlot() {
    if (!selected || selected.ownerId || buying) return;
    setBuying(true);
    try {
      if (DEMO_MODE) {
        const save = readDemoSave();
        if (save.ownedPlotIds.includes(selected.id)) return;
        if (save.balance < selected.basePrice) {
          setMessage("Недостаточно Credits. Выберите более доступный участок."); return;
        }
        const next = { ...save, balance: save.balance - selected.basePrice, ownedPlotIds: [...save.ownedPlotIds, selected.id] };
        localStorage.setItem(DEMO_SAVE_KEY, JSON.stringify(next));
        setBalance(next.balance);
        const daily = readDemoDailyState(); daily.landPurchases += 1; saveDemoDailyState(daily); setDailyMissions(toDailyMissionProgress(daily)); setCityEvent(toCityEventProgress(daily));
        unlockAchievement("land_owner");
        setPlots(old => old.map(plot => plot.id === selected.id ? { ...plot, status: "OWNED", ownerId: "demo-player" } : plot));
        setSelected(null); setMessage("Тестовая покупка выполнена · данные сохранены локально");
        return;
      }
      if (!token) return;
      const response = await fetch(`${API}/api/v1/plots/${selected.id}/purchase`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({})
      });
      const result = await response.json();
      if (!response.ok || !result.success) { setMessage(result.error?.code ?? "Покупка не удалась"); return; }
      setBalance(result.data.balance);
      await refreshServerAchievements();
      setPlots(old => old.map(plot => plot.id === selected.id ? { ...plot, status: "OWNED", ownerId: result.data.ownerId } : plot));
      setSelected(null); setMessage("Участок успешно приобретён");
    } catch {
      setMessage("Не удалось выполнить покупку. Проверьте состояние участка перед повторной попыткой.");
    } finally { setBuying(false); }
  }

  async function constructBuilding(type: string) {
    if (!selected || selected.ownerId !== (avatar?.playerId ?? (DEMO_MODE ? "demo-player" : "")) || selected.buildingType || buildingBusy) return;
    const item = buildingCatalog.find(entry => entry.type === type);
    if (!item) return;
    setBuildingBusy(true);
    try {
      if (DEMO_MODE) {
        const save = readDemoSave();
        if (save.balance < item.baseCost) { setMessage("Недостаточно Credits для строительства"); return; }
        const next = { ...save, balance: save.balance - item.baseCost, buildings: { ...(save.buildings ?? {}), [selected.id]: type } };
        localStorage.setItem(DEMO_SAVE_KEY, JSON.stringify(next));
        setBalance(next.balance);
        const daily = readDemoDailyState(); daily.buildings += 1; saveDemoDailyState(daily); setDailyMissions(toDailyMissionProgress(daily)); setCityEvent(toCityEventProgress(daily));
        unlockAchievement("first_build");
        setPlots(old => old.map(plot => plot.id === selected.id ? { ...plot, buildingType: type, buildingName: item.name, buildingLevel: 1 } : plot));
        setSelected(old => old ? { ...old, buildingType: type, buildingName: item.name, buildingLevel: 1 } : old);
        setMessage("Построено: " + item.name + ". Объект сохранён в тестовом городе.");
        return;
      }
      if (!token) return;
      const response = await fetch(API + "/api/v1/plots/" + selected.id + "/buildings", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ buildingType: type })
      });
      const result = await response.json();
      if (!response.ok || !result.success) { setMessage(result.error?.code ?? "Строительство не удалось"); return; }
      setBalance(result.data.balance);
      await refreshServerAchievements();
      setPlots(old => old.map(plot => plot.id === selected.id ? { ...plot, buildingType: type, buildingName: result.data.building.name, buildingLevel: 1 } : plot));
      setSelected(old => old ? { ...old, buildingType: type, buildingName: result.data.building.name, buildingLevel: 1 } : old);
      setMessage("Строительство завершено: " + result.data.building.name);
      void refreshProduction();
    } catch { setMessage("Не удалось построить объект. Обновите карту и проверьте участок."); }
    finally { setBuildingBusy(false); }
  }

  function resetDemo() {
    if (!DEMO_MODE) return;
    localStorage.removeItem(DEMO_SAVE_KEY);
    localStorage.removeItem(DEMO_AVATAR_KEY);
    localStorage.removeItem(DAILY_DEMO_KEY);
    setAchievements([]);
    setQuests(current => current.map(quest => ({ ...quest, progress: 0, completed: false })));
    setDailyMissions(toDailyMissionProgress(readDemoDailyState()));
    const spawn = readDemoAvatar();
    setBalance(10000); setPlots(demoPlots); setSelected(null); setAvatar(spawn); setAvatars([spawn]);
    setMessage("Тестовый аккаунт сброшен");
  }

  useEffect(() => {
    const now = new Date();
    const nextUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const timer = window.setTimeout(() => {
      if (DEMO_MODE) {
        const daily = readDemoDailyState();
        setDailyMissions(toDailyMissionProgress(daily));
        setCityEvent(toCityEventProgress(daily));
      } else void refreshServerAchievements();
    }, Math.max(1000, nextUtcMidnight - Date.now() + 250));
    return () => window.clearTimeout(timer);
  }, [token, dailyMissions]);

  const ownedBuildings = plots.filter(plot => !!plot.buildingType && (plot.ownerId === avatar?.playerId || (DEMO_MODE && plot.ownerId === "demo-player")))
    .map(plot => ({ plot, catalog: buildingCatalog.find(item => item.type === plot.buildingType) }))
    .filter((item): item is { plot: Plot; catalog: BuildingCatalogItem } => Boolean(item.catalog));
  const estimatedIncomePerHour = ownedBuildings.reduce((sum, item) => sum + (item.catalog.incomePerHour ?? 0) * (item.plot.buildingLevel ?? 1), 0);
  const estimatedUpkeepPerHour = ownedBuildings.reduce((sum, item) => sum + (item.catalog.upkeepPerHour ?? 0) * (item.plot.buildingLevel ?? 1), 0);

  return <main className="shell">
    {showPrologue && <Prologue onComplete={() => {
      localStorage.setItem("neon-city-prologue-v1", "seen");
      setShowPrologue(false);
      setMessage("Бату: добро пожаловать в Нео-Улус. Теперь будем делать деньги, а не ловить яков.");
    }} />}
    <BatuCompanion
      credits={balance}
      selectedPlot={selected ? { plotNumber: selected.plotNumber, landType: selected.landType, basePrice: selected.basePrice, ownerId: selected.ownerId } : null}
      ownPlotCount={plots.filter(plot => plot.ownerId === avatar?.playerId || (DEMO_MODE && plot.ownerId === "demo-player")).length}
      availablePlotCount={plots.filter(plot => !plot.ownerId && plot.status === "AVAILABLE").length}
      onlineCount={avatars.length}
      demoMode={DEMO_MODE}
      activeZone={activeZone}
      hasMoved={achievements.includes("first_steps") || (!!avatar && (avatar.gridX !== 10 || avatar.gridY !== 5))}
      builtCount={plots.filter(plot => !!plot.buildingType && (plot.ownerId === avatar?.playerId || (DEMO_MODE && plot.ownerId === "demo-player"))).length}
    />
    <header><div className="brand">NEON<span> CITY</span></div><div className="balance">CREDITS&nbsp; {balance ?? "—"}</div></header>
    <section className="economy-panel" aria-label="Экономика города">
      <div className="economy-heading"><div><span>ГОРОДСКАЯ ЭКОНОМИКА</span><strong>Доходы и производство</strong></div><small>{DEMO_MODE ? "ЛОКАЛЬНАЯ ОЦЕНКА" : "СЕРВЕРНЫЙ РАСЧЁТ"}</small></div>
      <div className="economy-totals">
        <article><small>Доход / час</small><strong>+{(DEMO_MODE ? estimatedIncomePerHour : economy?.incomePerHour ?? 0).toLocaleString("ru-RU")}</strong></article>
        <article><small>Содержание / час</small><strong>−{(DEMO_MODE ? estimatedUpkeepPerHour : economy?.upkeepPerHour ?? 0).toLocaleString("ru-RU")}</strong></article>
        <article><small>Чистый доход / час</small><strong className="economy-net">+{(DEMO_MODE ? estimatedIncomePerHour - estimatedUpkeepPerHour : economy?.netPerHour ?? 0).toLocaleString("ru-RU")}</strong></article>
        <article><small>Зданий в собственности</small><strong>{DEMO_MODE ? ownedBuildings.length : economy?.buildings.length ?? ownedBuildings.length}</strong></article>
      </div>
      <div className="economy-lower">
        <div className="economy-building-list">
          {ownedBuildings.length ? ownedBuildings.map(({ plot, catalog }) => {
            const liveBuilding = economy?.buildings.find(building => building.plotId === plot.id);
            return <div className="economy-building-row" key={plot.id}>
              <span><strong>{catalog.name}</strong><small>Уровень {plot.buildingLevel ?? 1}</small></span>
              <span>+{((catalog.incomePerHour ?? 0) - (catalog.upkeepPerHour ?? 0)) * (plot.buildingLevel ?? 1)} CR/ч</span>
              {catalog.resourceCode && <em>+{(catalog.resourcePerHour ?? 0) * (plot.buildingLevel ?? 1)} {catalog.resourceCode}/ч</em>}
              {DEMO_MODE && (plot.buildingLevel ?? 1) < catalog.maxLevel && <button type="button" className="building-upgrade-button" disabled title="Действие станет доступно после подключения Cloudflare Worker и D1">
                УЛУЧШИТЬ · {Math.ceil(catalog.baseCost * (plot.buildingLevel ?? 1) * 0.75).toLocaleString("ru-RU")} CR · НУЖЕН СЕРВЕР
              </button>}
              {DEMO_MODE && (plot.buildingLevel ?? 1) >= catalog.maxLevel && <small className="building-max-level">МАКСИМАЛЬНЫЙ УРОВЕНЬ</small>}
              {!DEMO_MODE && liveBuilding && liveBuilding.upgradeCost !== null && <button type="button" className="building-upgrade-button" disabled={!!upgradingBuilding || liveBuilding.state !== "ACTIVE" || (balance ?? 0) < liveBuilding.upgradeCost} onClick={() => void upgradeBuilding(liveBuilding.id)}>
                {upgradingBuilding === liveBuilding.id ? "УЛУЧШЕНИЕ…" : (balance ?? 0) < liveBuilding.upgradeCost ? "НЕДОСТАТОЧНО CREDITS" : `УЛУЧШИТЬ · ${liveBuilding.upgradeCost.toLocaleString("ru-RU")} CR`}
              </button>}
              {!DEMO_MODE && liveBuilding && liveBuilding.upgradeCost === null && <small className="building-max-level">МАКСИМАЛЬНЫЙ УРОВЕНЬ</small>}
            </div>;
          }) : <p className="economy-empty">Постройте первое здание, чтобы запустить городскую экономику.</p>}
        </div>
        <div className="economy-inventory">
          <strong>Склад ресурсов</strong>
          {DEMO_MODE ? <small>В демо показан расчёт ставок. Начисление выполняет игровой сервер.</small> :
            economy?.inventory.length ? economy.inventory.map(item => <span key={item.code}>{item.name}<b>{item.quantity.toLocaleString("ru-RU")}</b></span>) :
            <small>Ресурсы появятся после первого производственного цикла.</small>}
          {!DEMO_MODE && economy && economy.settledCredits > 0 && <small className="economy-settled">Начислено при обновлении: +{economy.settledCredits} Credits</small>}
        </div>
      </div>
      <div className="warehouse-card">
        <div className="warehouse-card-heading">
          <span><strong>Центральный склад</strong><small>Уровень {DEMO_MODE ? 1 : economy?.warehouse.level ?? 1} · единое хранилище ресурсов</small></span>
          <b>{DEMO_MODE ? "— / 1 000" : `${(economy?.warehouse.used ?? 0).toLocaleString("ru-RU")} / ${(economy?.warehouse.capacity ?? 1000).toLocaleString("ru-RU")}`}</b>
        </div>
        <div className="warehouse-meter"><span style={{ width: `${DEMO_MODE ? 0 : Math.min(100, ((economy?.warehouse.used ?? 0) / Math.max(1, economy?.warehouse.capacity ?? 1000)) * 100)}%` }} /></div>
        <small className="warehouse-hint">{DEMO_MODE ? "Управление складом станет доступно после подключения Cloudflare Worker и D1." :
          (economy?.warehouse.used ?? 0) >= (economy?.warehouse.capacity ?? 1000) ? "СКЛАД ЗАПОЛНЕН · освободите место или расширьте вместимость." :
          `Свободно: ${Math.max(0, (economy?.warehouse.capacity ?? 1000) - (economy?.warehouse.used ?? 0)).toLocaleString("ru-RU")} единиц.`}</small>
        {DEMO_MODE ? <button type="button" className="warehouse-upgrade" disabled>РАСШИРИТЬ · НУЖЕН СЕРВЕР</button> :
          economy?.warehouse.upgradeCost !== null && economy?.warehouse.upgradeCost !== undefined ?
            <button type="button" className="warehouse-upgrade" disabled={upgradingWarehouse || (balance ?? 0) < economy.warehouse.upgradeCost}
              onClick={() => void upgradeWarehouse()}>
              {upgradingWarehouse ? "РАСШИРЕНИЕ…" : (balance ?? 0) < economy.warehouse.upgradeCost ? "НЕДОСТАТОЧНО CREDITS" : `РАСШИРИТЬ · ${economy.warehouse.upgradeCost.toLocaleString("ru-RU")} CR`}
            </button> : <small className="building-max-level">МАКСИМАЛЬНЫЙ УРОВЕНЬ</small>}
      </div>
      {DEMO_MODE && <p className="economy-demo-note">Тестовый режим: пассивные начисления и производство ресурсов доступны после подключения серверной экономики.</p>}
    </section>
    <section className="production-panel" aria-label="Производственные цепочки">
      <div className="production-heading"><div><span>ПРОМЫШЛЕННЫЙ КОНТУР · НЕОНОВЫЙ ЦЕНТР</span><strong>Производственные линии</strong></div><small>РЕСУРСЫ → ПРОДУКЦИЯ</small></div>
      {DEMO_MODE ? <p className="production-note">В демо показаны только здания и расчёт экономики. Запуск производственных очередей доступен после подключения общего сервера.</p> : <>
        <div className="production-stock">
          <strong>Склад</strong>
          {productionData?.inventory.length ? productionData.inventory.map(item => <span key={item.code}><b>{item.code}</b> {item.quantity.toLocaleString("ru-RU")} <small>({item.reservedQuantity} резерв)</small></span>) : <small>Ресурсов пока нет. Получайте их от зданий или через биржу.</small>}
        </div>
        <div className="production-businesses">
          {productionData?.businesses.length ? productionData.businesses.map(business => {
            const running = productionData.jobs.find(job => job.businessId === business.id && job.status === "RUNNING");
            return <article className="production-business" key={business.id}>
              <div className="production-business-title"><strong>{business.buildingName}</strong><small>{business.buildingType} · уровень {business.level}</small></div>
              {business.recipes.length > 0 && <div className="production-automation">
                <label>Рецепт для автоматики
                  <select value={automationRecipes[business.id] ?? business.autoRecipeId ?? business.recipes[0].id}
                    onChange={event => setAutomationRecipes(current => ({ ...current, [business.id]: event.target.value }))}>
                    {business.recipes.map(recipe => <option key={recipe.id} value={recipe.id}>{recipe.name} · {recipe.outputCode}</option>)}
                  </select>
                </label>
                <button type="button" disabled={productionBusy || business.state !== "ACTIVE"}
                  className={business.autoEnabled ? "automation-toggle is-on" : "automation-toggle"}
                  onClick={() => void configureProductionAutomation(business, !business.autoEnabled)}>
                  {business.autoEnabled ? "АВТОМАТИКА ВКЛЮЧЕНА · ВЫКЛЮЧИТЬ" : "ВКЛЮЧИТЬ АВТОМАТИКУ"}
                </button>
                {business.autoEnabled === 1 && <small className="automation-status">Сервер автоматически забирает готовую продукцию и запускает следующий цикл. Нужны свободные ресурсы.</small>}
              </div>}
              {running && <div className="production-running"><span>В работе: {running.outputQuantity} {running.outputCode}</span><span>{Math.max(0,Math.ceil((running.completesAt-Date.now())/1000/60))} мин. осталось</span>
                {running.completesAt <= Date.now() && <button type="button" disabled={productionBusy} onClick={() => void collectProduction(running.id)}>ЗАБРАТЬ ПРОДУКЦИЮ</button>}
              </div>}
              {!running && business.state === "ACTIVE" && <div className="production-recipes">
                {business.recipes.map(recipe => <div className="production-recipe" key={recipe.id}>
                  <div><b>{recipe.name}</b><small>{recipe.inputs.map(input => `${input.quantity} ${input.code}`).join(" + ")} → {recipe.outputQuantity} {recipe.outputCode} · {Math.ceil(recipe.durationSec/60)} мин.</small></div>
                  <button type="button" disabled={productionBusy} onClick={() => void startProduction(business.id,recipe.id)}>ЗАПУСТИТЬ</button>
                </div>)}
              </div>}
              {!business.recipes.length && <small>Для этого типа здания рецепты пока не настроены.</small>}
              {business.state !== "ACTIVE" && <small>Здание временно не работает.</small>}
            </article>;
          }) : <p className="production-note">Постройте фабрику, офис или магазин, чтобы открыть производственную линию.</p>}
        </div>
        <div className="production-recent"><strong>Последние производственные задания</strong>
          {productionData?.jobs.length ? productionData.jobs.slice(0,8).map(job => <span key={job.id}>{job.buildingName} · {job.outputCode} × {job.outputQuantity} · {job.status === "COMPLETED" ? "получено" : job.completesAt <= Date.now() ? "готово к получению" : "в процессе"}</span>) : <small>Очередь пока пуста.</small>}
        </div>
      </>}
    </section>
    <section className="depot-panel" aria-label="Логистические депо">
      <div className="logistics-heading"><div><span>ТРАНСПОРТНЫЙ УЗЕЛ · НЕОНОВЫЙ ЦЕНТР</span><strong>Логистические депо</strong></div><small>ПАРКОВКА И РАСШИРЕНИЕ АВТОПАРКА</small></div>
      {DEMO_MODE ? <p className="production-note">Депо доступны в общем серверном режиме. В демо-превью строительство и покупка транспорта отключены.</p> : <>
        <div className="depot-capacity"><strong>{logisticsData?.fleetCount ?? 0} / {logisticsData?.fleetCapacity ?? 1}</strong><span>занято парковочных мест · базовое место включено</span></div>
        <div className="depot-list">
          {logisticsData?.depots?.length ? logisticsData.depots.map(depot => {
            const nextCost = depot.level < 5 ? depot.level * 2500 : 0;
            return <article key={depot.id}>
              <div><b>Депо · участок #{depot.plotNumber}</b><small>Уровень {depot.level}/5 · парковка +{depot.parkingCapacity} мест · координаты {depot.gridX}:{depot.gridY}</small></div>
              <button type="button" disabled={depot.level >= 5 || depotUpgradeBusy !== null || (balance ?? 0) < nextCost} onClick={() => void upgradeDepot(depot.id)}>
                {depotUpgradeBusy === depot.id ? "УЛУЧШАЕМ…" : depot.level >= 5 ? "МАКСИМУМ" : `УЛУЧШИТЬ · ${nextCost.toLocaleString("ru-RU")} CR`}
              </button>
            </article>;
          }) : <small>Собственных депо пока нет. Постройте первое, чтобы расширить парковку.</small>}
        </div>
        <div className="depot-build-list">
          <strong>Свободные участки под депо · 5 000 CR</strong>
          {logisticsData?.depotBuildSites?.length ? logisticsData.depotBuildSites.slice(0,6).map(site => <button key={site.plotId} type="button" disabled={depotBuildBusy || (balance ?? 0) < 5000} onClick={() => void buildDepot(site.plotId)}>
            {depotBuildBusy && depotBuildRequest?.plotId === site.plotId ? "СТРОИМ…" : `Участок #${site.plotNumber} · ${site.gridX}:${site.gridY} · ПОСТРОИТЬ`}
          </button>) : <small>Нет свободных участков. Приобретите дополнительную землю.</small>}
        </div>
      </>}
    </section>
    <section className="service-station-panel" aria-label="Сервисные станции">
      <div className="logistics-heading"><div><span>ГОРОДСКОЙ СЕРВИС · ПРЕДПРИНИМАТЕЛЬСТВО</span><strong>Зарядные и топливные станции</strong></div><small>ПУБЛИЧНОЕ ОБСЛУЖИВАНИЕ ТРАНСПОРТА</small></div>
      {DEMO_MODE ? <p className="production-note">Станции доступны в серверном режиме. Строительство, пополнение запасов и обслуживание транспорта включатся после подключения Worker и применения миграции 0021.</p> : <>
        <div className="station-price-legend"><span>ENERGY · 6 CR/ед.</span><span>ТОПЛИВО · 8 CR/ед.</span><span>Владельцу · 80% выручки</span></div>
        <div className="service-station-list">
          {logisticsData?.serviceStations?.length ? logisticsData.serviceStations.map(station => {
            const matchingVehicles = (logisticsData?.fleet ?? []).filter(vehicle => vehicle.status === "AVAILABLE" && vehicle.fuelType === station.stationType && vehicle.fuel < vehicle.fuelCapacity);
            const availableSupply = station.stationType === "ENERGY" ? Math.max(0, (logisticsData?.centralInventory.find(item => item.code === "ENERGY")?.quantity ?? 0) - (logisticsData?.centralInventory.find(item => item.code === "ENERGY")?.reservedQuantity ?? 0)) : Math.max(0, Math.floor((balance ?? 0) / 4));
            const restockAmount = Math.min(100, station.capacity - station.stock, availableSupply);
            return <article key={station.id}>
              <div className="station-card-heading"><b>{station.stationType === "ENERGY" ? "Зарядная станция" : "Топливная станция"} · участок #{station.plotNumber}</b><small>{station.isOwn ? "ВАША СТАНЦИЯ" : "ПУБЛИЧНАЯ СТАНЦИЯ"} · {station.gridX}:{station.gridY}</small></div>
              <div className="station-stock"><span>Запас · {station.stock}/{station.capacity}</span><div><i style={{width:Math.min(100, station.stock / station.capacity * 100) + "%"}} /></div></div>
              <small>Цена {station.unitPrice} CR за единицу · {station.isOwn ? "пополнение доступно владельцу" : "оплата заправки идёт владельцу"}</small>
              {station.isOwn && <button type="button" disabled={stationRestockBusy !== null || station.stock >= station.capacity || restockAmount <= 0} onClick={() => void restockServiceStation(station)}>
                {stationRestockBusy === station.id ? "ПОПОЛНЕНИЕ…" : station.stock >= station.capacity ? "ЗАПАС ПОЛНЫЙ" : station.stationType === "ENERGY" ? "ЗАГРУЗИТЬ " + restockAmount + " ENERGY" : "ЗАКУПИТЬ " + restockAmount + " · " + (restockAmount * 4) + " CR"}
              </button>}
              {matchingVehicles.map(vehicle => <button key={vehicle.id} type="button" disabled={stationServiceBusy !== null || station.stock <= 0 || (balance ?? 0) < Math.min(vehicle.fuelCapacity - vehicle.fuel, station.stock) * station.unitPrice} onClick={() => void serviceRefuelAtStation(station, vehicle)}>
                {stationServiceBusy === vehicle.id ? "ОБСЛУЖИВАНИЕ…" : "Заправить " + vehicle.name + " · до " + Math.min(vehicle.fuelCapacity - vehicle.fuel, station.stock) + " ед."}
              </button>)}
              {!station.isOwn && matchingVehicles.length === 0 && <small>Нет доступного транспорта подходящего типа с неполным баком.</small>}
            </article>;
          }) : <small>В городе пока нет сервисных станций.</small>}
        </div>
        <div className="station-build-sites"><strong>Построить станцию · 8 000 CR</strong>
          {logisticsData?.serviceStationBuildSites?.length ? logisticsData.serviceStationBuildSites.slice(0,6).map(site => <div key={site.plotId}>
            <span>Участок #{site.plotNumber} · {site.gridX}:{site.gridY}</span>
            <button type="button" disabled={stationBuildBusy || (balance ?? 0) < 8000} onClick={() => void buildServiceStation(site.plotId, "ENERGY")}>{stationBuildBusy && stationBuildRequest?.plotId === site.plotId && stationBuildRequest.stationType === "ENERGY" ? "СТРОИМ…" : "ЗАРЯДНАЯ"}</button>
            <button type="button" disabled={stationBuildBusy || (balance ?? 0) < 8000} onClick={() => void buildServiceStation(site.plotId, "FUEL")}>{stationBuildBusy && stationBuildRequest?.plotId === site.plotId && stationBuildRequest.stationType === "FUEL" ? "СТРОИМ…" : "ТОПЛИВНАЯ"}</button>
          </div>) : <small>Нет свободных участков под строительство.</small>}
        </div>
      </>}
    </section>
    <section className="repair-workshop-panel" aria-label="Ремонтные мастерские">
      <div className="logistics-heading"><div><span>ТРАНСПОРТНЫЙ СЕРВИС · НОВЫЙ БИЗНЕС</span><strong>Ремонтные мастерские</strong></div><small>ПУБЛИЧНЫЙ РЕМОНТ ЗА КОМПЛЕКТУЮЩИЕ</small></div>
      {DEMO_MODE ? <p className="production-note">Мастерские доступны в серверном режиме после подключения Worker и применения миграции 0022.</p> : <>
        <div className="station-price-legend"><span>18 CR за пункт состояния</span><span>1 COMPONENTS на 10 пунктов ремонта</span><span>Владельцу · 80% выручки</span></div>
        <div className="service-station-list">
          {logisticsData?.repairWorkshops?.length ? logisticsData.repairWorkshops.map(workshop => {
            const available = Math.max(0, (logisticsData?.centralInventory.find(item => item.code === "COMPONENTS")?.quantity ?? 0) - (logisticsData?.centralInventory.find(item => item.code === "COMPONENTS")?.reservedQuantity ?? 0));
            const restockAmount = Math.min(50, workshop.componentCapacity - workshop.componentStock, available);
            const repairableVehicles = workshop.isOwn ? [] : (logisticsData?.fleet ?? []).filter(vehicle => vehicle.status === "AVAILABLE" && vehicle.condition < 100);
            return <article key={workshop.id}>
              <div className="station-card-heading"><b>Ремонтная мастерская · участок #{workshop.plotNumber}</b><small>{workshop.isOwn ? "ВАША МАСТЕРСКАЯ" : "ПУБЛИЧНЫЙ СЕРВИС"} · {workshop.gridX}:{workshop.gridY}</small></div>
              <div className="station-stock"><span>Комплектующие · {workshop.componentStock}/{workshop.componentCapacity}</span><div><i style={{width:Math.min(100, workshop.componentStock / workshop.componentCapacity * 100) + "%"}} /></div></div>
              {workshop.isOwn ? <>
                <small>Пополнение из центрального склада · до 50 COMPONENTS за операцию.</small>
                <button type="button" disabled={repairWorkshopRestockBusy !== null || restockAmount <= 0} onClick={() => void restockRepairWorkshop(workshop)}>
                  {repairWorkshopRestockBusy === workshop.id ? "ПОПОЛНЕНИЕ…" : restockAmount > 0 ? "ЗАГРУЗИТЬ " + restockAmount + " COMPONENTS" : "НЕТ КОМПЛЕКТУЮЩИХ ИЛИ МЕСТА"}
                </button>
              </> : repairableVehicles.length ? repairableVehicles.map(vehicle => {
                const points = 100 - vehicle.condition;
                const components = Math.ceil(points / 10);
                const price = points * 18;
                return <button key={vehicle.id} type="button" disabled={repairWorkshopServiceBusy !== null || workshop.componentStock < components || (balance ?? 0) < price} onClick={() => void serviceRepairAtWorkshop(workshop, vehicle)}>
                  {repairWorkshopServiceBusy === vehicle.id ? "РЕМОНТ…" : "РЕМОНТ " + vehicle.name + " · " + points + " ед. · " + price.toLocaleString("ru-RU") + " CR"}
                </button>;
              }) : <small>Нет доступного транспорта с износом для обслуживания.</small>}
            </article>;
          }) : <small>В городе пока нет ремонтных мастерских.</small>}
        </div>
        <div className="station-build-sites"><strong>Построить ремонтную мастерскую · 12 000 CR</strong>
          {logisticsData?.repairWorkshopBuildSites?.length ? logisticsData.repairWorkshopBuildSites.slice(0,6).map(site => <div key={site.plotId}>
            <span>Участок #{site.plotNumber} · {site.gridX}:{site.gridY}</span>
            <button type="button" disabled={repairWorkshopBuildBusy || (balance ?? 0) < 12000} onClick={() => void buildRepairWorkshop(site.plotId)}>
              {repairWorkshopBuildBusy && repairWorkshopBuildRequest?.plotId === site.plotId ? "СТРОИМ…" : "ПОСТРОИТЬ"}
            </button>
          </div>) : <small>Нет свободных участков под строительство.</small>}
        </div>
      </>}
    </section>
    <section className="road-infrastructure-panel" aria-label="Дорожная инфраструктура">
      <div className="logistics-heading"><div><span>ГОРОДСКАЯ ИНФРАСТРУКТУРА</span><strong>Дорожная инфраструктура</strong></div><small>СТРОИТЕЛЬСТВО И УЛУЧШЕНИЯ</small></div>
      {DEMO_MODE ? <p className="production-note">Демо-предпросмотр. Строительство и улучшение дорог включатся после подключения Worker и применения миграций 0015–0016.</p> : <>
        <div className="road-infrastructure-stats">
          <span><b>{logisticsData?.roads.length ?? 0}</b><small>Ваши дорожные сегменты</small></span>
          <span><b>{logisticsData?.roads.reduce((sum, road) => sum + road.level, 0) ?? 0}</b><small>Уровни инфраструктуры</small></span>
          <span><b>до +50%</b><small>Скорость рейсов по дорогам</small></span>
        </div>
        <div className="road-build-list">
          <strong>Ваша дорожная сеть</strong>
          {logisticsData?.roads.length ? logisticsData.roads.map(road => {
            const nextCost = road.level < 5 ? road.level * 900 : 0;
            return <article key={road.id}>
              <span>Дорога · ур. {road.level}/5 <small>· координаты {road.gridX}:{road.gridY}</small></span>
              <button type="button" disabled={road.level >= 5 || roadUpgradeBusy !== null || (balance ?? 0) < nextCost}
                onClick={() => void upgradeRoad(road.id)}>
                {roadUpgradeBusy === road.id ? "Улучшаем…" : road.level >= 5 ? "Максимум" : `Улучшить · ${nextCost.toLocaleString("ru-RU")} CR`}
              </button>
            </article>;
          }) : <small>Пока нет построенных дорог.</small>}
        </div>
        <div className="road-build-list">
          <strong>Доступные участки для строительства</strong>
          {logisticsData?.roadBuildSites.length ? logisticsData.roadBuildSites.slice(0,8).map(site => <article key={site.plotId}>
            <span>Участок #{site.plotNumber} <small>· координаты {site.gridX}:{site.gridY}</small></span>
            <button type="button" disabled={roadBuildBusy || (balance ?? 0) < 1200} onClick={() => void buildRoad(site.plotId)}>
              {roadBuildBusy && roadBuildRequest?.plotId === site.plotId ? "Строим…" : "Построить · 1 200 CR"}
            </button>
          </article>) : <small>Нет свободных принадлежащих вам участков. Купите пустой участок, чтобы построить дорогу.</small>}
        </div>
      </>}
    </section>
    <section className="logistics-panel" aria-label="Городская логистика">
      <div className="logistics-heading"><div><span>ТОРГОВАЯ И ПРОМЫШЛЕННАЯ ЛОГИСТИКА</span><strong>Грузовые перевозки</strong></div><small>ЦЕНТРАЛЬНЫЙ СКЛАД ↔ ПРЕДПРИЯТИЯ</small></div>
      {DEMO_MODE ? <>
        <p className="production-note">Предпросмотр автопарка. Покупка и рейсы включатся после подключения Cloudflare Worker и применения миграций 0013–0014.</p>
        <div className="logistics-fleet">
          <div className="logistics-fleet-heading"><strong>Каталог транспорта</strong><small>Демонстрационные характеристики</small></div>
          {demoLogisticsVehicleCatalog.map(vehicle => <article key={vehicle.code} className="logistics-vehicle">
            <div><b>{vehicle.name}</b><small>{vehicle.cargoCapacity.toLocaleString("ru-RU")} ед. · скорость ×{vehicle.speedMultiplier.toFixed(1)}</small></div>
            <span className="vehicle-available">{vehicle.purchaseCost.toLocaleString("ru-RU")} CR</span>
          </article>)}
          <div className="logistics-buy-vehicles">
            {demoLogisticsVehicleCatalog.map(vehicle => <button key={vehicle.code} type="button" disabled>
              Купить {vehicle.name} · {vehicle.purchaseCost.toLocaleString("ru-RU")} CR
              <small>{vehicle.cargoCapacity} ед. · скорость ×{vehicle.speedMultiplier.toFixed(1)}</small><small>{vehicle.fuelType === "ENERGY" ? "Заряд" : "Топливо"}: бак {vehicle.fuelCapacity} · рейс −{vehicle.fuelPerTrip}</small>
            </button>)}
          </div>
        </div>
      </> : <>
        <div className="logistics-central-stock"><strong>Центральный склад</strong>
          {logisticsData?.centralInventory.length ? logisticsData.centralInventory.map(item => <span key={item.code}><b>{item.code}</b> {item.quantity.toLocaleString("ru-RU")} <small>({item.reservedQuantity} резерв)</small></span>) : <small>Свободных ресурсов на центральном складе пока нет.</small>}
        </div>
        <div className="logistics-fleet">
          <div className="logistics-fleet-heading"><strong>Автопарк</strong><small>Одна машина — один активный рейс</small></div>
          {logisticsData?.fleet.length ? logisticsData.fleet.map(vehicle => <article key={vehicle.id} className="logistics-vehicle">
            <div><b>{vehicle.name}</b><small>{vehicle.cargoCapacity.toLocaleString("ru-RU")} ед. · скорость ×{vehicle.speedMultiplier.toFixed(1)}</small>
              <small>{vehicle.depotPlotNumber ? `Депо · участок #${vehicle.depotPlotNumber}` : "Не закреплён за депо · стартовое место"}</small>
              <div className="vehicle-condition"><span>Состояние · {vehicle.condition}%</span><div><i style={{width:vehicle.condition + "%"}} /></div></div>
              <div className="vehicle-fuel"><span>{vehicle.fuelType === "ENERGY" ? "Заряд" : "Топливо"} · {vehicle.fuel}/{vehicle.fuelCapacity} · рейс −{vehicle.fuelPerTrip}</span><div><i style={{width:Math.min(100, vehicle.fuel / vehicle.fuelCapacity * 100) + "%"}} /></div></div>
            </div>
            <span className={vehicle.status === "AVAILABLE" ? "vehicle-available" : "vehicle-busy"}>{vehicle.status === "AVAILABLE" ? "ГОТОВ" : "В РЕЙСЕ"}</span>
            {vehicle.status === "AVAILABLE" && vehicle.fuel < vehicle.fuelCapacity ? <button type="button" className="vehicle-refuel" disabled={vehicleRefuelBusy !== null || (balance ?? 0) < (vehicle.fuelCapacity - vehicle.fuel) * (vehicle.fuelType === "ENERGY" ? 10 : 12)} onClick={() => void refuelLogisticsVehicle(vehicle.id)}>
              {vehicleRefuelBusy === vehicle.id ? "ЗАПРАВКА…" : vehicle.fuelType === "ENERGY" ? "БЫСТРАЯ ЗАРЯДКА · " + ((vehicle.fuelCapacity - vehicle.fuel) * 10).toLocaleString("ru-RU") + " CR" : "СИСТЕМНОЕ ТОПЛИВО · " + ((vehicle.fuelCapacity - vehicle.fuel) * 12).toLocaleString("ru-RU") + " CR"}
            </button> : null}
            {vehicle.status === "AVAILABLE" && vehicle.condition < 100 ? <button type="button" className="vehicle-repair" disabled={vehicleRepairBusy !== null || (balance ?? 0) < (100 - vehicle.condition) * 20} onClick={() => void repairLogisticsVehicle(vehicle.id)}>
              {vehicleRepairBusy === vehicle.id ? "РЕМОНТ…" : "РЕМОНТ · " + ((100 - vehicle.condition) * 20).toLocaleString("ru-RU") + " CR"}
            </button> : null}
            {vehicle.status === "AVAILABLE" && logisticsData?.depots.length ? <select aria-label={`Депо для ${vehicle.name}`} value={vehicle.depotId ?? ""} disabled={vehicleAssignBusy !== null}
              onChange={event => { if (event.target.value) void assignVehicleToDepot(vehicle.id, event.target.value); }}>
              <option value="">Не закреплено</option>
              {logisticsData.depots.map(depot => <option key={depot.id} value={depot.id}>Депо · участок #{depot.plotNumber}</option>)}
            </select> : null}
          </article>) : <small>Автопарк пока пуст. Приобретите первый транспорт.</small>}
          <div className="logistics-buy-vehicles">
            {logisticsData?.vehicleCatalog.map(vehicle => <button key={vehicle.code} type="button" disabled={vehiclePurchaseBusy}
              onClick={() => void purchaseLogisticsVehicle(vehicle.code)}>
              Купить {vehicle.name} · {vehicle.purchaseCost.toLocaleString("ru-RU")} CR
              <small>{vehicle.cargoCapacity} ед. · скорость ×{vehicle.speedMultiplier.toFixed(1)}</small>
            </button>)}
          </div>
        </div>
        {logisticsData?.businesses.length ? <>
          <div className="logistics-form">
            <label>Предприятие
              <select value={logisticsBusinessId || logisticsData.businesses[0].id} onChange={event => { setLogisticsBusinessId(event.target.value); setLogisticsRequestKey(""); }}>
                {logisticsData.businesses.map(business => <option key={business.id} value={business.id}>{business.buildingName} · ур. {business.level}</option>)}
              </select>
            </label>
            <label>Направление
              <select value={logisticsDirection} onChange={event => { setLogisticsDirection(event.target.value as "TO_BUSINESS" | "TO_CENTRAL"); setLogisticsRequestKey(""); }}>
                <option value="TO_BUSINESS">Центральный склад → предприятие</option>
                <option value="TO_CENTRAL">Предприятие → центральный склад</option>
              </select>
            </label>
            <label>Транспорт
              <select value={logisticsVehicleId} onChange={event => { setLogisticsVehicleId(event.target.value); setLogisticsRequestKey(""); }}>
                {(logisticsData.fleet ?? []).filter(vehicle => vehicle.status === "AVAILABLE").map(vehicle =>
                  <option key={vehicle.id} value={vehicle.id}>{vehicle.name} · до {vehicle.cargoCapacity} ед.</option>)}
              </select>
            </label>
            <label>Ресурс
              <select value={logisticsResourceCode} onChange={event => { setLogisticsResourceCode(event.target.value); setLogisticsRequestKey(""); }}>
                {Array.from(new Map([...(logisticsData.centralInventory ?? []), ...(logisticsData.businesses.find(item => item.id === logisticsBusinessId)?.inventory ?? [])].map(item => [item.code, item] as const)).values())
                  .map(item => <option key={item.code} value={item.code}>{item.code} · {item.name}</option>)}
              </select>
            </label>
            <label>Количество
              <input type="number" min="1" max="100000" step="1" value={logisticsQuantity} onChange={event => { setLogisticsQuantity(event.target.value); setLogisticsRequestKey(""); }} />
            </label>
            <button type="button" disabled={logisticsBusy || !logisticsResourceCode || !logisticsVehicleId || !logisticsData.fleet.some(vehicle => vehicle.id === logisticsVehicleId && vehicle.status === "AVAILABLE")} onClick={() => void dispatchLogisticsTransfer()}>
              {logisticsBusy ? "ОТПРАВКА…" : "ОТПРАВИТЬ ГРУЗ"}
            </button>
          </div>
          <div className="logistics-enterprises">
            {logisticsData.businesses.map(business => <article key={business.id} className="logistics-enterprise">
              <div><strong>{business.buildingName}</strong><small>{business.businessType} · склад {business.storageUsed.toLocaleString("ru-RU")} / {business.storageCapacity.toLocaleString("ru-RU")}</small></div>
              <div className="logistics-enterprise-stock">{business.inventory.length ? business.inventory.map(item => <span key={item.code}>{item.code}: {item.quantity}</span>) : <small>Локальный склад пуст</small>}</div>
            </article>)}
          </div>
        </> : <p className="production-note">Постройте фабрику, офис или магазин, чтобы открыть локальные склады.</p>}
        <div className="logistics-transfers"><strong>История перевозок</strong>
          {logisticsData?.transfers.length ? logisticsData.transfers.slice(0,8).map(transfer => <span key={transfer.id}>
            {transfer.direction === "TO_BUSINESS" ? "→" : "←"} {transfer.buildingName} · {transfer.resourceCode} × {transfer.quantity} · {logisticsData.fleet.find(vehicle => vehicle.id === transfer.vehicleId)?.name ?? "Транспорт"} ·
            {transfer.status === "DELIVERED" ? " доставлено" : transfer.status === "WAITING_SPACE" ? " ожидает свободного места" : ` прибытие ${new Date(transfer.arrivesAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}`}
          </span>) : <small>Перевозок пока нет.</small>}
        </div>
      </>}
    </section>
    <section className="market-panel" aria-label="Рынок ресурсов">
      <div className="market-heading"><div><span>ТОРГОВЫЙ ТРАКТ · БИРЖА</span><strong>Рынок ресурсов</strong></div><small>КОМИССИЯ ГОРОДА · 2%</small></div>
      {DEMO_MODE ? <p className="market-demo-note">Биржа подключается к общему серверу. В демо-режиме заявки, резервы и сделки отключены.</p> : <>
        <div className="market-toolbar">
          <label>Ресурс<select value={marketResource} onChange={event => setMarketResource(event.target.value)}>
            <option value="METAL">METAL · Металл</option><option value="ENERGY">ENERGY · Энергия</option>
            <option value="ELECTRONICS">ELECTRONICS · Электроника</option><option value="COMPONENTS">COMPONENTS · Компоненты</option>
            <option value="GOODS">GOODS · Товары</option>
          </select></label>
          <div className="market-wallet"><small>Ваш баланс</small><strong>{(marketData?.balance ?? balance ?? 0).toLocaleString("ru-RU")} CR</strong></div>
          <div className="market-wallet"><small>На складе · свободно</small><strong>{Math.max(0, (marketData?.inventory.quantity ?? 0) - (marketData?.inventory.reservedQuantity ?? 0))}</strong></div>
        </div>
        <div className="market-layout">
          <div className="market-order-form">
            <div className="market-side-switch"><button className={marketSide === "BUY" ? "active buy" : ""} onClick={() => setMarketSide("BUY")} type="button">Купить</button><button className={marketSide === "SELL" ? "active sell" : ""} onClick={() => setMarketSide("SELL")} type="button">Продать</button></div>
            <label>Цена за единицу, CR<input type="number" min="1" max="10000000" step="1" value={marketPrice} onChange={event => setMarketPrice(event.target.value)} /></label>
            <label>Количество<input type="number" min="1" max="1000000" step="1" value={marketQuantity} onChange={event => setMarketQuantity(event.target.value)} /></label>
            <div className="market-order-total"><span>{marketSide === "BUY" ? "Резерв покупки" : "Будет зарезервировано"}</span><strong>{(Math.max(0, Number(marketPrice) || 0) * Math.max(0, Number(marketQuantity) || 0)).toLocaleString("ru-RU")} {marketSide === "BUY" ? "CR" : "ед."}</strong></div>
            <button type="button" disabled={marketBusy || !marketData} onClick={() => void placeMarketOrder()}>{marketBusy ? "ОБРАБОТКА…" : marketSide === "BUY" ? "ВЫСТАВИТЬ ПОКУПКУ" : "ВЫСТАВИТЬ ПРОДАЖУ"}</button>
            <small>Покупка резервирует Credits, продажа — ресурс. Неисполненный остаток можно отменить.</small>
          </div>
          <div className="market-book">
            <div className="market-book-column sell-book"><strong>Продажа · ASK</strong>{marketData?.sellBook.length ? marketData.sellBook.map(level => <div key={level.price}><span>{level.price.toLocaleString("ru-RU")}</span><b>{level.quantity.toLocaleString("ru-RU")}</b></div>) : <small>Нет заявок на продажу</small>}</div>
            <div className="market-book-column buy-book"><strong>Покупка · BID</strong>{marketData?.buyBook.length ? marketData.buyBook.map(level => <div key={level.price}><span>{level.price.toLocaleString("ru-RU")}</span><b>{level.quantity.toLocaleString("ru-RU")}</b></div>) : <small>Нет заявок на покупку</small>}</div>
          </div>
        </div>
        <div className="market-lower">
          <div className="market-my-orders"><strong>Мои заявки</strong>{marketData?.myOrders.length ? marketData.myOrders.map(order => <div className="market-order-row" key={order.id}><span className={order.side === "BUY" ? "buy-text" : "sell-text"}>{order.side === "BUY" ? "ПОКУПКА" : "ПРОДАЖА"}</span><span>{order.price} CR × {order.remainingQuantity}/{order.quantity}</span><button type="button" disabled={marketBusy} onClick={() => void cancelMarketOrder(order.id)}>Отменить</button></div>) : <small>Активных заявок нет</small>}</div>
          <div className="market-trades"><strong>Последние сделки</strong>{marketData?.trades.length ? marketData.trades.slice(0, 8).map(trade => <div className="market-trade-row" key={trade.id}><span>{trade.price.toLocaleString("ru-RU")} CR</span><b>× {trade.quantity}</b><small>{new Date(trade.createdAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</small></div>) : <small>Сделок пока нет</small>}</div>
        </div>
        <div className="market-footer"><span>Комиссия с продавца: 2%</span><span>Казна города: {(marketData?.cityTreasury ?? 0).toLocaleString("ru-RU")} CR</span></div>
      </>}
    </section>
    <section className="contracts-panel" aria-label="Контракты поставок">
      <div className="contracts-heading"><div><span>ПРОИЗВОДСТВЕННЫЕ СВЯЗИ · НЕОНОВЫЙ ЦЕНТР</span><strong>Контракты поставок</strong></div><small>ОПЛАТА ЗАРЕЗЕРВИРОВАНА</small></div>
      {DEMO_MODE ? <p className="contracts-demo-note">Контракты требуют общего сервера. В демонстрационном режиме реальные резервы, поставки и выплаты отключены.</p> : <>
        <div className="contracts-create">
          <div className="contracts-create-title"><strong>Заказать ресурсы</strong><small>Сумма заказа резервируется на вашем балансе</small></div>
          <label>Ресурс<select value={contractResource} onChange={event => setContractResource(event.target.value)}>
            <option value="METAL">METAL · Металл</option><option value="ENERGY">ENERGY · Энергия</option>
            <option value="ELECTRONICS">ELECTRONICS · Электроника</option><option value="COMPONENTS">COMPONENTS · Компоненты</option>
            <option value="GOODS">GOODS · Товары</option>
          </select></label>
          <label>Цена за единицу, CR<input type="number" min="1" max="10000000" value={contractPrice} onChange={event => setContractPrice(event.target.value)} /></label>
          <label>Количество<input type="number" min="1" max="100000" value={contractQuantity} onChange={event => setContractQuantity(event.target.value)} /></label>
          <label>Срок<select value={contractDuration} onChange={event => setContractDuration(event.target.value)}><option value="1">1 день</option><option value="3">3 дня</option><option value="7">7 дней</option></select></label>
          <div className="contracts-total"><small>Резервируется</small><strong>{(Math.max(0,Number(contractPrice)||0)*Math.max(0,Number(contractQuantity)||0)).toLocaleString("ru-RU")} CR</strong></div>
          <button type="button" disabled={contractBusy || !contractsData} onClick={() => void createPlayerContract()}>{contractBusy ? "ОБРАБОТКА…" : "ОПУБЛИКОВАТЬ КОНТРАКТ"}</button>
        </div>
        <div className="contracts-columns">
          <div className="contracts-list">
            <strong>Открытые заказы города</strong>
            {contractsData?.available.length ? contractsData.available.map(contract => <article className="contract-card" key={contract.id}>
              <div className="contract-card-top"><b>{contract.resourceCode}</b><span>{contract.buyerName}</span></div>
              <div className="contract-terms"><strong>{contract.quantity.toLocaleString("ru-RU")} ед.</strong><strong>{contract.unitPrice.toLocaleString("ru-RU")} CR/ед.</strong></div>
              <small>Общая сумма: {(contract.quantity*contract.unitPrice).toLocaleString("ru-RU")} CR · до {new Date(contract.expiresAt).toLocaleDateString("ru-RU")}</small>
              <button type="button" disabled={contractBusy} onClick={() => void contractAction(contract.id,"accept")}>ПРИНЯТЬ И ВЗЯТЬ В РАБОТУ</button>
            </article>) : <small>Пока нет открытых заказов других игроков.</small>}
          </div>
          <div className="contracts-list">
            <strong>Мои контракты</strong>
            {contractsData?.mine.length ? contractsData.mine.map(contract => <article className="contract-card" key={contract.id}>
              <div className="contract-card-top"><b>{contract.resourceCode}</b><span>{contract.myRole === "BUYER" ? "ВЫ ЗАКАЗЧИК" : "ВЫ ПОСТАВЩИК"}</span></div>
              <div className="contract-terms"><strong>{contract.quantity.toLocaleString("ru-RU")} ед.</strong><strong>{(contract.quantity*contract.unitPrice).toLocaleString("ru-RU")} CR</strong></div>
              <small>{contract.status === "OPEN" ? "Ожидает поставщика" : `Поставщик: ${contract.sellerName ?? "—"}`} · до {new Date(contract.expiresAt).toLocaleDateString("ru-RU")}</small>
              {contract.status === "ACCEPTED" && contract.myRole === "SELLER" && <button type="button" disabled={contractBusy} onClick={() => void contractAction(contract.id,"deliver")}>ПОДТВЕРДИТЬ ПОСТАВКУ</button>}
              <button className="contract-cancel" type="button" disabled={contractBusy || (contract.status === "ACCEPTED" && contract.myRole !== "SELLER")} onClick={() => void contractAction(contract.id,"cancel")}>{contract.status === "ACCEPTED" ? "ОТКАЗАТЬСЯ ОТ ПОСТАВКИ" : "ОТМЕНИТЬ ЗАКАЗ"}</button>
            </article>) : <small>Вы пока не создавали и не принимали контракты.</small>}
          </div>
        </div>
        <div className="contracts-footer"><span>Комиссия города: 2% с поставщика</span><span>Ваш баланс: {(contractsData?.balance ?? 0).toLocaleString("ru-RU")} CR</span></div>
      </>}
    </section>
    <section className="achievement-strip" aria-label="Достижения">
      <div className="achievement-heading"><span>ДОСТИЖЕНИЯ</span><strong>{achievements.length} / 3</strong></div>
      <div className="achievement-list">
        {achievementCatalog.map(item => {
          const unlocked = achievements.includes(item.id);
          return <article className={unlocked ? "achievement-card unlocked" : "achievement-card"} key={item.id}>
            <span className="achievement-icon">{item.icon}</span>
            <span className="achievement-copy"><strong>{item.title}</strong><small>{unlocked ? "Выполнено" : item.description}</small></span>
            <span className="achievement-reward">{unlocked ? "✓" : `+${item.reward}`}</span>
          </article>;
        })}
      </div>
    </section>
    {cityEvent && <section className="city-event" aria-label="Событие города">
      <div className="city-event-top"><span>ОБЩЕГОРОДСКОЕ СОБЫТИЕ</span><small>РАЙОН · {cityEvent.districtName.toUpperCase()}</small></div>
      <div className="city-event-main"><div className="city-event-copy"><h2>{cityEvent.title}</h2><p>{cityEvent.description}</p><small>До обновления события — 00:00 UTC</small></div>
        <div className="city-event-action"><strong>+{cityEvent.reward} Credits · каждому участнику</strong><div className="city-event-progress"><i style={{ width: `${Math.min(100, cityEvent.progress / Math.max(1, cityEvent.target) * 100)}%` }} /></div><small>{DEMO_MODE ? "Прогресс демо" : "Прогресс города"}: {cityEvent.progress} / {cityEvent.target}</small><small>Участников: {cityEvent.participants} · Ваш вклад: {cityEvent.personalContribution}</small>
          <button type="button" disabled={!cityEvent.completed || cityEvent.personalContribution < cityEvent.minContribution || cityEvent.claimed || claimingMission !== null} onClick={() => void claimDailyMission(cityEvent.code)}>{cityEvent.claimed ? "НАГРАДА ПОЛУЧЕНА" : claimingMission === cityEvent.code ? "..." : cityEvent.completed ? cityEvent.personalContribution >= cityEvent.minContribution ? "ЗАБРАТЬ НАГРАДУ" : "НУЖЕН ВКЛАД" : "ВНЕСТИ ВКЛАД"}</button>
        </div>
      </div>
    </section>}
    {!DEMO_MODE && cityEventHistory.length > 0 && <section className="city-event-history" aria-label="История общегородских событий">
      <div className="city-event-history-heading"><span>ЛЕТОПИСЬ НЕО-УЛУСА</span><strong>Прошлые события</strong></div>
      <div className="city-event-history-list">
        {cityEventHistory.map(item => <article className={item.completed ? "city-event-history-item completed" : "city-event-history-item"} key={item.date}>
          <div><strong>{item.code === "event_steppe_patrol" ? "Огни степи" : item.code === "event_forge_pulse" ? "Пульс кузницы" : "Ярмарка Нео-Улуса"}</strong><small>{item.date} · участников: {item.participants}</small></div>
          <div className="city-event-history-progress"><span>{item.progress} / {item.target}</span><i><b style={{ width: `${Math.min(100, item.progress / Math.max(1, item.target) * 100)}%` }} /></i></div>
          <em>{item.completed ? "ЦЕЛЬ ДОСТИГНУТА" : "В ПРОЦЕССЕ"}</em>
        </article>)}
      </div>
    </section>}
    <section className="daily-missions" aria-label="Ежедневные миссии">
      <div className="daily-heading"><div><span>ЕЖЕДНЕВНЫЙ КОНТРАКТ</span><strong>Задачи на сегодня</strong></div><small>Сброс в 00:00 UTC</small></div>
      <div className="daily-list">
        {dailyMissions.map(mission => <article className={mission.claimed ? "daily-card claimed" : "daily-card"} key={mission.code}>
          <div className="daily-card-copy"><strong>{mission.title}</strong><p>{mission.description}</p><small>{mission.progress} / {mission.target} · +{mission.reward} Credits</small></div>
          <div className="daily-card-action">
            <div className="daily-progress"><i style={{ width: `${Math.min(100, mission.progress / Math.max(1, mission.target) * 100)}%` }} /></div>
            <button type="button" disabled={!mission.completed || mission.claimed || claimingMission !== null} onClick={() => void claimDailyMission(mission.code)}>
              {mission.claimed ? "ПОЛУЧЕНО" : claimingMission === mission.code ? "..." : mission.completed ? "ЗАБРАТЬ" : "В ПРОЦЕССЕ"}
            </button>
          </div>
        </article>)}
        {dailyMissions.length === 0 && <p className="daily-empty">Ежедневные контракты появятся после подключения игрового сервера.</p>}
      </div>
    </section>
    <section className="quest-journal" aria-label="Журнал заданий">
      <div className="quest-heading"><div><span>ЖУРНАЛ ОПЕРАТИВНЫХ ЗАДАНИЙ</span><strong>Путь основателя</strong></div><b>{quests.filter(quest => quest.completed).length} / {quests.length || 3}</b></div>
      <div className="quest-list">
        {(quests.length ? quests : [
          { id: "first_steps", title: "Осмотреть Нео-Улус", description: "Отойдите от точки появления и исследуйте улицы.", progress: 0, target: 1, completed: false, reward: 100 },
          { id: "land_owner", title: "Свой первый участок", description: "Приобретите свободную землю в городе.", progress: 0, target: 1, completed: false, reward: 250 },
          { id: "first_build", title: "Основание бизнеса", description: "Постройте первое здание на своей земле.", progress: 0, target: 1, completed: false, reward: 500 }
        ]).map(quest => <article className={quest.completed ? "quest-card completed" : "quest-card"} key={quest.id}>
          <div className="quest-card-top"><strong>{quest.title}</strong><span>{quest.completed ? "ВЫПОЛНЕНО" : `${quest.progress} / ${quest.target}`}</span></div>
          <p>{quest.description}</p>
          <div className="quest-progress"><i style={{ width: `${Math.min(100, quest.progress / Math.max(1, quest.target) * 100)}%` }} /></div>
          <small>{quest.completed ? (quest.completedAt ? `Выполнено ${new Date(quest.completedAt).toLocaleDateString()}` : "Задание завершено") : "Награда за выполнение начисляется автоматически"} · +{quest.reward} Credits</small>
        </article>)}
      </div>
    </section>
    {DEMO_MODE && <div className="demo-note">
      DEMO BUILD · тестовые Credits · покупки не являются реальными
      <button className="reset-button" onClick={resetDemo}>Сбросить тест</button>
    </div>}
    <section className="intro"><div className="eyebrow">ONE CITY · FOUR DISTRICTS · ONE ECONOMY</div><h1>НЕО-УЛУС</h1><p>{message}</p></section>
    <section className="district-selector" aria-label="Районы города">
      <button className={activeZone === null ? "district-chip active" : "district-chip"} onClick={() => setActiveZone(null)}>Весь город</button>
      {zones.map(zone => <button key={zone.id} className={activeZone === zone.id ? "district-chip active" : "district-chip"} style={{ "--zone-color": zone.css } as React.CSSProperties} onClick={() => setActiveZone(activeZone === zone.id ? null : zone.id)}><i />{zone.name}</button>)}
    </section>
    <section className="city"><Application width={760} height={420} backgroundColor={0x080d20} antialias>
      <pixiContainer x={0} y={0}>
        <CityBackdrop />
        <LogisticsRouteOverlay transfers={logisticsData?.transfers ?? []} />
        {[
          ...plots.map(plot => ({ kind: "plot" as const, depth: plot.x + plot.y, x: plot.x, plot })),
          ...(logisticsData?.roads ?? []).map(road => ({ kind: "road" as const, depth: road.gridX + road.gridY, x: road.gridX, road })),
          ...(logisticsData?.depots ?? []).map(depot => ({ kind: "depot" as const, depth: depot.gridX + depot.gridY, x: depot.gridX, depot })),
          ...(logisticsData?.serviceStations ?? []).map(station => ({ kind: "station" as const, depth: station.gridX + station.gridY, x: station.gridX, station })),
          ...(logisticsData?.repairWorkshops ?? []).map(workshop => ({ kind: "repairWorkshop" as const, depth: workshop.gridX + workshop.gridY, x: workshop.gridX, workshop })),
          ...avatars.map(item => ({ kind: "avatar" as const, depth: item.gridX + item.gridY, x: item.gridX, avatar: item })),
          ...(logisticsData?.transfers ?? []).filter(item => item.status === "IN_TRANSIT" && item.vehicleId).map(item => ({
            kind: "vehicle" as const, depth: Math.min(19, item.gridX + item.gridY), x: item.gridX, transfer: item,
            vehicleCode: logisticsData?.fleet.find(vehicle => vehicle.id === item.vehicleId)?.code ?? "VAN"
          })),
          { kind: "batu" as const, depth: 15, x: 10 }
        ].sort((a, b) => a.depth - b.depth || a.x - b.x || (a.kind === "plot" ? -1 : 1)).map(item =>
          item.kind === "plot"
            ? <PlotNode key={item.plot.id} plot={item.plot} selected={selected?.id === item.plot.id} activeZone={activeZone} onSelect={() => setSelected(item.plot)} />
            : item.kind === "road"
              ? <RoadSegmentMarker key={item.road.id} road={item.road} />
              : item.kind === "depot"
                ? <DepotMarker key={item.depot.id} depot={item.depot} />
                : item.kind === "station"
                  ? <ServiceStationMarker key={item.station.id} station={item.station} />
                  : item.kind === "repairWorkshop"
                    ? <RepairWorkshopMarker key={item.workshop.id} workshop={item.workshop} />
                    : item.kind === "avatar"
              ? <AvatarMarker key={item.avatar.playerId} avatar={item.avatar} own={item.avatar.playerId === avatar?.playerId} />
              : item.kind === "vehicle"
                ? <LogisticsVehicleMarker key={item.transfer.id} transfer={item.transfer} vehicleCode={item.vehicleCode} />
                : <BatuMarker key="batu-npc" avatar={avatar} />
        )}
      </pixiContainer>
    </Application></section>
    <div className="city-transport-legend" aria-label="Легенда транспорта"><span><i className="drone"/> Дрон</span><span><i className="van"/> Фургон</span><span><i className="truck"/> Грузовик</span><small>Движущиеся маркеры отображаются при активных рейсах.</small></div>
    <section className="district-caption"><span>{activeZone ? zones.find(zone => zone.id === activeZone)?.name : "НЕО-УЛУС · ГОРОДСКАЯ СЕТКА"}</span><small>{activeZone ? "Выбран сектор · остальные участки приглушены" : "4 визуальных сектора · 200 земельных участков"}</small></section>
    <section className="city-status">
      <span><i className="avatar-dot own-dot"/> Ваш персонаж</span>
      <span><i className="avatar-dot other-dot"/> Игроки: {avatars.length}</span>
      <span className="movement-hint">Перемещение: WASD / стрелки</span>
    </section>
    <section className="movement-controls" aria-label="Управление персонажем">
      <button onClick={() => void moveAvatar(0, -1)} aria-label="Вверх">↑</button>
      <div><button onClick={() => void moveAvatar(-1, 0)} aria-label="Влево">←</button><button onClick={() => void moveAvatar(0, 1)} aria-label="Вниз">↓</button><button onClick={() => void moveAvatar(1, 0)} aria-label="Вправо">→</button></div>
    </section>
    <section className="panel property-panel">{selected ? <>
      <div className="property-summary"><small>УЧАСТОК #{selected.plotNumber}</small><h2>{selected.landType === "PREMIUM" ? "Премиальная земля" : selected.landType === "COMMERCIAL" ? "Коммерческая земля" : "Стандартная земля"}</h2>
        <p>{selected.ownerId ? "Собственность игрока" : `Цена участка: ${selected.basePrice} Credits`}</p>
        <small className="plot-district">РАЙОН · {zones.find(zone => zone.id === zoneFor(selected.x, selected.y))?.name ?? "Нео-Улус"}</small>
        {selected.buildingType ? <div className="built-status"><span className="building-glyph">{getBuildingVisual(selected.buildingType).asset.src ? <img src={getBuildingVisual(selected.buildingType).asset.src!} alt="" /> : getBuildingVisual(selected.buildingType).glyph}</span><span><strong>{selected.buildingName ?? buildingCatalog.find(item => item.type === selected.buildingType)?.name ?? selected.buildingType}</strong><small>УРОВЕНЬ {selected.buildingLevel ?? 1} · ЗДАНИЕ ПОСТРОЕНО</small></span></div> : selected.ownerId ? <p className="empty-building">На участке пока нет здания. Выберите проект для строительства.</p> : null}
      </div>
      {!selected.ownerId ? <button disabled={buying} onClick={buyPlot}>{buying ? "Покупка…" : "Купить участок"}</button> :
        selected.ownerId === (avatar?.playerId ?? (DEMO_MODE ? "demo-player" : "")) && !selected.buildingType ?
          <div className="building-picker"><div className="building-picker-heading"><strong>Каталог строительства</strong><small>ОДНО ЗДАНИЕ НА УЧАСТОК</small></div>
            <div className="building-options">{buildingCatalog.map(item => <button key={item.type} className="building-option" disabled={buildingBusy || (balance ?? 0) < item.baseCost} onClick={() => void constructBuilding(item.type)}>
              <span className="building-option-icon">{getBuildingVisual(item.type).asset.src ? <img src={getBuildingVisual(item.type).asset.src!} alt="" loading="lazy" /> : getBuildingVisual(item.type).glyph}</span>
              <span className="building-option-copy"><strong>{item.name}</strong><small>{item.category ?? "Городская инфраструктура"} · чистый доход +{((item.incomePerHour ?? 0) - (item.upkeepPerHour ?? 0)).toLocaleString("ru-RU")} CR/ч</small>{item.resourceCode && <small>Производство: +{item.resourcePerHour ?? 0} {item.resourceCode}/ч</small>}</span>
              <span className="building-option-price">{item.baseCost.toLocaleString("ru-RU")} <small>CR</small></span>
            </button>)}</div>
            {buildingBusy && <small className="building-progress">Подтверждаем строительство…</small>}
          </div> : selected.buildingType ? <span className="building-complete">Здание уже построено</span> : <span className="building-complete">Чужая собственность</span>}
    </> : <p>Выберите участок на карте, чтобы посмотреть его свойства.</p>}</section>
    <footer>NEON CITY · MVP 0.2 · {DEMO_MODE ? "LOCAL DEMO" : "SERVER AUTHORITATIVE"}<button className="replay-prologue" onClick={() => setShowPrologue(true)}>Повторить вступление</button></footer>
  </main>;
}
