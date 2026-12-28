import { useEffect, useState } from "react";
import { Application, extend } from "@pixi/react";
import { Container, Graphics } from "pixi.js";
import { gridToScreen } from "../game/isometric";
extend({ Container, Graphics });
type Plot = { id: string; plotNumber: number; x: number; y: number; landType: string; basePrice: number; status: string; ownerId: string | null };
const API = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8787";
function Tile({ plot, selected, onSelect }: { plot: Plot; selected: boolean; onSelect: () => void }) {
  const p = gridToScreen(plot.x, plot.y);
  return <pixiGraphics x={p.x + 220} y={p.y + 45} draw={g => {
    g.clear(); g.moveTo(0, 0).lineTo(64, 32).lineTo(0, 64).lineTo(-64, 32).closePath();
    g.fill(selected ? 0xff3eb5 : plot.ownerId ? 0x263d67 : 0x172344);
    g.stroke({ color: selected ? 0x65f5ff : 0x3c6a9c, width: 2 });
  }} eventMode="static" cursor="pointer" onPointerDown={onSelect} />;
}
export default function App() {
  const [plots, setPlots] = useState<Plot[]>([]), [selected, setSelected] = useState<Plot | null>(null);
  const [token, setToken] = useState<string | null>(sessionStorage.getItem("neon-token"));
  const [message, setMessage] = useState("Подключение к городу…"), [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    const initData = (window as any).Telegram?.WebApp?.initData ?? "";
    if (!token && initData) fetch(`${API}/api/v1/auth/telegram`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData }) })
      .then(r => r.json()).then(data => { if (data.success) { sessionStorage.setItem("neon-token", data.data.accessToken); setToken(data.data.accessToken); } else setMessage("Ошибка Telegram-авторизации"); })
      .catch(() => setMessage("API недоступен"));
  }, []);
  useEffect(() => {
    if (!token) { setMessage("Откройте игру через Telegram Mini App"); return; }
    const headers = { Authorization: `Bearer ${token}` };
    Promise.all([fetch(`${API}/api/v1/city/map`, { headers }).then(r => r.json()), fetch(`${API}/api/v1/player/me`, { headers }).then(r => r.json())])
      .then(([map, me]) => { if (map.success) setPlots(map.data.plots); if (me.success) setBalance(me.data.credits); setMessage("NEON CENTRAL · общий город"); })
      .catch(() => setMessage("Не удалось загрузить город"));
  }, [token]);
  async function buyPlot() {
    if (!selected || !token) return;
    const response = await fetch(`${API}/api/v1/plots/${selected.id}/purchase`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({}) });
    const result = await response.json();
    if (result.success) { setBalance(result.data.balance); setPlots(old => old.map(p => p.id === selected.id ? { ...p, status: "OWNED", ownerId: result.data.ownerId } : p)); setSelected(null); }
    else setMessage(result.error?.code ?? "Покупка не удалась");
  }
  return <main className="shell">
    <header><div className="brand">NEON<span> CITY</span></div><div className="balance">CREDITS&nbsp; {balance ?? "—"}</div></header>
    <section className="intro"><div className="eyebrow">ONE CITY · ONE ECONOMY</div><h1>NEON CENTRAL</h1><p>{message}</p></section>
    <section className="city"><Application width={Math.min(window.innerWidth - 24, 760)} height={520} backgroundColor={0x080d20} antialias>
      <pixiContainer x={0} y={10}>{plots.map(plot => <Tile key={plot.id} plot={plot} selected={selected?.id === plot.id} onSelect={() => setSelected(plot)} />)}</pixiContainer>
    </Application></section>
    <section className="panel">{selected ? <><div><small>УЧАСТОК #{selected.plotNumber}</small><h2>{selected.landType}</h2><p>{selected.ownerId ? "Участок уже принадлежит игроку" : `Цена: ${selected.basePrice} Credits`}</p></div><button disabled={!!selected.ownerId} onClick={buyPlot}>Купить участок</button></> : <p>Выберите участок на карте, чтобы посмотреть его свойства.</p>}</section>
    <footer>NEON CITY · MVP 0.1 · SERVER AUTHORITATIVE</footer>
  </main>;
}