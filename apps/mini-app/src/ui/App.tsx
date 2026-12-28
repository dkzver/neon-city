import { useEffect, useState } from "react";
import { Application, extend } from "@pixi/react";
import { Container, Graphics } from "pixi.js";
import { gridToScreen } from "../game/isometric";

extend({ Container, Graphics });

type Plot = {
  id: string; plotNumber: number; x: number; y: number; landType: string;
  basePrice: number; status: string; ownerId: string | null;
};

const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";
const API = import.meta.env.VITE_API_URL ?? "";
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
type DemoSave = { balance: number; ownedPlotIds: string[] };
const DEMO_SAVE_KEY = "neon-city-demo-save";
function readDemoSave(): DemoSave {
  try {
    const value = JSON.parse(localStorage.getItem(DEMO_SAVE_KEY) ?? "null");
    if (value && Number.isFinite(value.balance) && Array.isArray(value.ownedPlotIds)) return value;
  } catch { /* use fresh test account */ }
  return { balance: 10000, ownedPlotIds: [] };
}
function Tile({ plot, selected, onSelect }: { plot: Plot; selected: boolean; onSelect: () => void }) {
  const p = gridToScreen(plot.x, plot.y);
  return <pixiGraphics x={p.x + 270} y={p.y + 70}
    draw={g => {
      g.clear(); g.moveTo(0, 0).lineTo(22, 11).lineTo(0, 22).lineTo(-22, 11).closePath();
      g.fill(selected ? 0xff3eb5 : plot.ownerId ? 0x263d67 : 0x172344);
      g.stroke({ color: selected ? 0x65f5ff : 0x3c6a9c, width: 2 });
    }}
    eventMode="static" cursor="pointer" onPointerDown={onSelect} />;
}
export default function App() {
  const [plots, setPlots] = useState<Plot[]>([]);
  const [selected, setSelected] = useState<Plot | null>(null);
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("neon-token"));
  const [message, setMessage] = useState("Подключение к городу…");
  const [balance, setBalance] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    if (!DEMO_MODE) return;
    const save = readDemoSave();
    setBalance(save.balance);
    setPlots(demoPlots.map(plot => save.ownedPlotIds.includes(plot.id)
      ? { ...plot, status: "OWNED", ownerId: "demo-player" } : plot));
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
      })
    ]).then(([map, me]) => {
      if (cancelled) return;
      setPlots(map.data.plots); setBalance(me.data.credits); setMessage("NEON CENTRAL · общий город");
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
        const next = { balance: save.balance - selected.basePrice, ownedPlotIds: [...save.ownedPlotIds, selected.id] };
        localStorage.setItem(DEMO_SAVE_KEY, JSON.stringify(next));
        setBalance(next.balance);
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
      setPlots(old => old.map(plot => plot.id === selected.id ? { ...plot, status: "OWNED", ownerId: result.data.ownerId } : plot));
      setSelected(null); setMessage("Участок успешно приобретён");
    } catch {
      setMessage("Не удалось выполнить покупку. Проверьте состояние участка перед повторной попыткой.");
    } finally { setBuying(false); }
  }

  function resetDemo() {
    if (!DEMO_MODE) return;
    localStorage.removeItem(DEMO_SAVE_KEY);
    setBalance(10000); setPlots(demoPlots); setSelected(null); setMessage("Тестовый аккаунт сброшен");
  }

  return <main className="shell">
    <header><div className="brand">NEON<span> CITY</span></div><div className="balance">CREDITS&nbsp; {balance ?? "—"}</div></header>
    {DEMO_MODE && <div className="demo-note">
      DEMO BUILD · тестовые Credits · покупки не являются реальными
      <button className="reset-button" onClick={resetDemo}>Сбросить тест</button>
    </div>}
    <section className="intro"><div className="eyebrow">ONE CITY · ONE ECONOMY</div><h1>NEON CENTRAL</h1><p>{message}</p></section>
    <section className="city"><Application width={760} height={420} backgroundColor={0x080d20} antialias>
      <pixiContainer x={0} y={10}>{plots.map(plot => <Tile key={plot.id} plot={plot}
        selected={selected?.id === plot.id} onSelect={() => setSelected(plot)} />)}</pixiContainer>
    </Application></section>
    <section className="panel">{selected ? <>
      <div><small>УЧАСТОК #{selected.plotNumber}</small><h2>{selected.landType}</h2>
        <p>{selected.ownerId ? "Участок уже принадлежит игроку" : `Цена: ${selected.basePrice} Credits`}</p></div>
      <button disabled={!!selected.ownerId || buying} onClick={buyPlot}>{buying ? "Покупка…" : "Купить участок"}</button>
    </> : <p>Выберите участок на карте, чтобы посмотреть его свойства.</p>}</section>
    <footer>NEON CITY · MVP 0.1 · {DEMO_MODE ? "LOCAL DEMO" : "SERVER AUTHORITATIVE"}</footer>
  </main>;
}
