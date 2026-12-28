import { useEffect, useRef, useState } from "react";
import { Application, extend } from "@pixi/react";
import { Container, Graphics } from "pixi.js";
import { gridToScreen } from "../game/isometric";
import { BatuCompanion, Prologue } from "./Prologue";

extend({ Container, Graphics });

type Plot = {
  id: string; plotNumber: number; x: number; y: number; landType: string;
  basePrice: number; status: string; ownerId: string | null;
};
type Avatar = {
  playerId: string; displayName: string; gridX: number; gridY: number;
  facing?: string; appearance?: Record<string, unknown>;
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
type DemoSave = { balance: number; ownedPlotIds: string[] };
const DEMO_SAVE_KEY = "neon-city-demo-save";
function readDemoSave(): DemoSave {
  try {
    const value = JSON.parse(localStorage.getItem(DEMO_SAVE_KEY) ?? "null");
    if (value && Number.isFinite(value.balance) && Array.isArray(value.ownedPlotIds)) return value;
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
function AvatarMarker({ avatar, own }: { avatar: Avatar; own: boolean }) {
  const p = gridToScreen(avatar.gridX, avatar.gridY);
  return <pixiGraphics x={p.x + 270} y={p.y + 81}
    draw={g => {
      g.clear();
      g.circle(0, 0, own ? 8 : 6).fill(own ? 0x58f5ff : 0xff5ab8);
      g.circle(0, 0, own ? 11 : 9).stroke({ color: own ? 0xd8ffff : 0xffb5df, width: 1.5, alpha: 0.9 });
    }} />;
}
export default function App() {
  const [plots, setPlots] = useState<Plot[]>([]);
  const [selected, setSelected] = useState<Plot | null>(null);
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("neon-token"));
  const [message, setMessage] = useState("Подключение к городу…");
  const [balance, setBalance] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);
  const [showPrologue, setShowPrologue] = useState(() => localStorage.getItem("neon-city-prologue-v1") !== "seen");
  const [avatar, setAvatar] = useState<Avatar | null>(null);
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const moveLock = useRef(false);

  useEffect(() => {
    if (!DEMO_MODE) return;
    const save = readDemoSave();
    const ownAvatar = readDemoAvatar();
    setBalance(save.balance);
    setAvatar(ownAvatar);
    setAvatars([ownAvatar]);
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
      setPlots(map.data.plots); setBalance(me.data.credits); setAvatar(me.data.avatar);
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

  async function moveAvatar(dx: number, dy: number) {
    if (!avatar || moveLock.current) return;
    const next = { ...avatar, gridX: avatar.gridX + dx, gridY: avatar.gridY + dy };
    if (next.gridX < 0 || next.gridY < 0 || next.gridX >= 20 || next.gridY >= 10) return;
    moveLock.current = true;
    try {
      if (DEMO_MODE) {
        localStorage.setItem(DEMO_AVATAR_KEY, JSON.stringify(next));
        setAvatar(next); setAvatars([next]);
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
        const moved = result.data as Avatar;
        setAvatar(moved);
        setAvatars(current => [...current.filter(item => item.playerId !== moved.playerId), moved]);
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
    localStorage.removeItem(DEMO_AVATAR_KEY);
    const spawn = readDemoAvatar();
    setBalance(10000); setPlots(demoPlots); setSelected(null); setAvatar(spawn); setAvatars([spawn]);
    setMessage("Тестовый аккаунт сброшен");
  }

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
    />
    <header><div className="brand">NEON<span> CITY</span></div><div className="balance">CREDITS&nbsp; {balance ?? "—"}</div></header>
    {DEMO_MODE && <div className="demo-note">
      DEMO BUILD · тестовые Credits · покупки не являются реальными
      <button className="reset-button" onClick={resetDemo}>Сбросить тест</button>
    </div>}
    <section className="intro"><div className="eyebrow">ONE CITY · ONE ECONOMY</div><h1>NEON CENTRAL</h1><p>{message}</p></section>
    <section className="city"><Application width={760} height={420} backgroundColor={0x080d20} antialias>
      <pixiContainer x={0} y={10}>
        {plots.map(plot => <Tile key={plot.id} plot={plot} selected={selected?.id === plot.id} onSelect={() => setSelected(plot)} />)}
        {avatars.map(item => <AvatarMarker key={item.playerId} avatar={item} own={item.playerId === avatar?.playerId} />)}
      </pixiContainer>
    </Application></section>
    <section className="city-status">
      <span><i className="avatar-dot own-dot"/> Ваш персонаж</span>
      <span><i className="avatar-dot other-dot"/> Игроки: {avatars.length}</span>
      <span className="movement-hint">Перемещение: WASD / стрелки</span>
    </section>
    <section className="movement-controls" aria-label="Управление персонажем">
      <button onClick={() => void moveAvatar(0, -1)} aria-label="Вверх">↑</button>
      <div><button onClick={() => void moveAvatar(-1, 0)} aria-label="Влево">←</button><button onClick={() => void moveAvatar(0, 1)} aria-label="Вниз">↓</button><button onClick={() => void moveAvatar(1, 0)} aria-label="Вправо">→</button></div>
    </section>
    <section className="panel">{selected ? <>
      <div><small>УЧАСТОК #{selected.plotNumber}</small><h2>{selected.landType}</h2>
        <p>{selected.ownerId ? "Участок уже принадлежит игроку" : `Цена: ${selected.basePrice} Credits`}</p></div>
      <button disabled={!!selected.ownerId || buying} onClick={buyPlot}>{buying ? "Покупка…" : "Купить участок"}</button>
    </> : <p>Выберите участок на карте, чтобы посмотреть его свойства.</p>}</section>
    <footer>NEON CITY · MVP 0.2 · {DEMO_MODE ? "LOCAL DEMO" : "SERVER AUTHORITATIVE"}<button className="replay-prologue" onClick={() => setShowPrologue(true)}>Повторить вступление</button></footer>
  </main>;
}
