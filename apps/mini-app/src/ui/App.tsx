import { useEffect, useState } from "react";
import { Application, extend } from "@pixi/react";
import { Container, Graphics } from "pixi.js";
import { gridToScreen } from "../game/isometric";

extend({ Container, Graphics });

type Plot = {
  id: string;
  plotNumber: number;
  x: number;
  y: number;
  landType: string;
  basePrice: number;
  status: string;
  ownerId: string | null;
};

const API = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8787";

function Tile({ plot, selected, onSelect }: { plot: Plot; selected: boolean; onSelect: () => void }) {
  const p = gridToScreen(plot.x, plot.y);
  return (
    <pixiGraphics
      x={p.x + 270}
      y={p.y + 70}
      draw={g => {
        g.clear();
        g.moveTo(0, 0).lineTo(22, 11).lineTo(0, 22).lineTo(-22, 11).closePath();
        g.fill(selected ? 0xff3eb5 : plot.ownerId ? 0x263d67 : 0x172344);
        g.stroke({ color: selected ? 0x65f5ff : 0x3c6a9c, width: 2 });
      }}
      eventMode="static"
      cursor="pointer"
      onPointerDown={onSelect}
    />
  );
}

export default function App() {
  const [plots, setPlots] = useState<Plot[]>([]);
  const [selected, setSelected] = useState<Plot | null>(null);
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem("neon-token"));
  const [message, setMessage] = useState("Подключение к городу…");
  const [balance, setBalance] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    const initData = (window as any).Telegram?.WebApp?.initData ?? "";
    if (token || !initData) return;

    let cancelled = false;
    fetch(`${API}/api/v1/auth/telegram`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData })
    })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error?.code ?? "Ошибка Telegram-авторизации");
        if (cancelled) return;
        sessionStorage.setItem("neon-token", data.data.accessToken);
        setToken(data.data.accessToken);
      })
      .catch(error => {
        if (!cancelled) setMessage(error instanceof Error ? error.message : "API недоступен");
      });

    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    if (!token) {
      setMessage("Откройте игру через Telegram Mini App");
      return;
    }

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
    ])
      .then(([map, me]) => {
        if (cancelled) return;
        setPlots(map.data.plots);
        setBalance(me.data.credits);
        setMessage("NEON CENTRAL · общий город");
      })
      .catch(error => {
        if (!cancelled) {
          if (error instanceof Error && error.message === "UNAUTHORIZED") {
            sessionStorage.removeItem("neon-token");
            setToken(null);
          }
          setMessage(error instanceof Error ? error.message : "Не удалось загрузить город");
        }
      });

    return () => { cancelled = true; };
  }, [token]);

  async function buyPlot() {
    if (!selected || !token || selected.ownerId || buying) return;
    setBuying(true);
    try {
      const response = await fetch(`${API}/api/v1/plots/${selected.id}/purchase`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID()
        },
        body: JSON.stringify({})
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setMessage(result.error?.code ?? "Покупка не удалась");
        return;
      }
      setBalance(result.data.balance);
      setPlots(old => old.map(plot => plot.id === selected.id
        ? { ...plot, status: "OWNED", ownerId: result.data.ownerId }
        : plot));
      setSelected(null);
      setMessage("Участок успешно приобретён");
    } catch {
      setMessage("Не удалось связаться с сервером. Проверьте состояние участка перед повторной покупкой.");
    } finally {
      setBuying(false);
    }
  }

  return (
    <main className="shell">
      <header>
        <div className="brand">NEON<span> CITY</span></div>
        <div className="balance">CREDITS&nbsp; {balance ?? "—"}</div>
      </header>
      <section className="intro">
        <div className="eyebrow">ONE CITY · ONE ECONOMY</div>
        <h1>NEON CENTRAL</h1>
        <p>{message}</p>
      </section>
      <section className="city">
        <Application width={760} height={420} backgroundColor={0x080d20} antialias>
          <pixiContainer x={0} y={10}>
            {plots.map(plot => (
              <Tile
                key={plot.id}
                plot={plot}
                selected={selected?.id === plot.id}
                onSelect={() => setSelected(plot)}
              />
            ))}
          </pixiContainer>
        </Application>
      </section>
      <section className="panel">
        {selected ? (
          <>
            <div>
              <small>УЧАСТОК #{selected.plotNumber}</small>
              <h2>{selected.landType}</h2>
              <p>{selected.ownerId ? "Участок уже принадлежит игроку" : `Цена: ${selected.basePrice} Credits`}</p>
            </div>
            <button disabled={!!selected.ownerId || buying} onClick={buyPlot}>
              {buying ? "Покупка…" : "Купить участок"}
            </button>
          </>
        ) : (
          <p>Выберите участок на карте, чтобы посмотреть его свойства.</p>
        )}
      </section>
      <footer>NEON CITY · MVP 0.1 · SERVER AUTHORITATIVE</footer>
    </main>
  );
}
