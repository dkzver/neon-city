import { useEffect, useState } from "react";
import "./prologue.css";

type Scene = {
  chapter: string;
  title: string;
  text: string;
  batu: string;
  accent: string;
};

const scenes: Scene[] = [
  {
    chapter: "АЛТАЙ · XVI ВЕК",
    title: "До того, как здесь загорелся неон",
    text: "В степи у подножия Алтая нойон и его верный нукер Бату смотрят на бескрайние земли. Они мечтают объединить роды, построить великий город и взять под контроль торговые пути. План простой: сначала город, потом караваны, потом весь мир.",
    batu: "Нойон, я уже придумал название столицы. Но сначала предлагаю найти место, где зимой не сдувает юрту.",
    accent: "THE OLD WORLD"
  },
  {
    chapter: "ОХОТА НА СНЕЖНОГО БАРСА",
    title: "История пошла не по плану",
    text: "На охоте за снежным барсом нойон поскользнулся на камне. В этот момент як чихнул так мощно, что с горы сорвался снежный ком. Бату успел крикнуть что-то про плохую логистику — и всё исчезло в белой метели.",
    batu: "Я говорил, что надо было нанять проводника. Но нет: «Бату, я сам знаю дорогу». Зато теперь у нас будет очень длинный отпуск.",
    accent: "UNPLANNED CRYO EVENT"
  },
  {
    chapter: "НЕИЗВЕСТНОСТЬ · МНОГО ВЕКОВ СПУСТЯ",
    title: "Пробуждение",
    text: "Под толщей вечной мерзлоты учёные будущего обнаружили две древние криокапсулы. Экспедиция восстановила тела и перенесла сознание нойона и Бату в современные кибер-оболочки. Мир изменился. Торговые пути стали сетями, кони — дронами, а за землю теперь платят цифровыми кредитами.",
    batu: "Хорошая новость: нас разморозили. Плохая: за хранение капсул выставили счёт. Я пока не стал его открывать.",
    accent: "SYSTEM REBOOT"
  },
  {
    chapter: "NEON CITY · НЕО-УЛУС",
    title: "Старая степь. Новые правила.",
    text: "На месте прежнего стойбища вырос NEON CITY — мегаполис корпораций, рынков, небоскрёбов-гэр и светящихся торговых трактов. Местные считают древних кочевников примитивными. Они ещё не поняли, что караван — это логистическая сеть, орда — распределённая корпорация, а контроль перевала — инфраструктурная монополия.",
    batu: "Они называют это блокчейном. Мы называли это «не теряй общий скот и записывай, кто кому должен». Прогресс, нойон.",
    accent: "WELCOME TO THE NEW STEPPE"
  },
  {
    chapter: "ТВОЯ ИСТОРИЯ НАЧИНАЕТСЯ",
    title: "Построим улус заново",
    text: "Теперь ты — нойон нового времени. Покупай участки, строй жильё и предприятия, производи товары, торгуй с другими игроками и объединяйся в Кибер-Орды. Здесь власть не наследуют — её создают капиталом, умом и умением договариваться.",
    batu: "Первое правило Нео-Улуса: не покупай землю, пока не проверил налоги. Второе: если увидишь кибер-коня на крыше мэрии — это, скорее всего, мой.",
    accent: "ONE CITY · ONE ECONOMY"
  }
];

function SceneArt({ index }: { index: number }) {
  return <svg className={`prologue-art prologue-art-${index}`} viewBox="0 0 760 230" preserveAspectRatio="xMidYMid slice" role="img" aria-label={["Ночная степь и юрта у гор Алтая","Снежная лавина в горах","Криокапсулы в лаборатории будущего","Неоновый город на месте степного стойбища","План города Нео-Улус"][index]}>
    <defs>
      <linearGradient id="sky-grad" x1="0" y1="0" x2="0" y2="1"><stop stopColor={index < 2 ? "#18254c" : "#17153d"}/><stop offset="1" stopColor={index < 2 ? "#08162c" : "#080d22"}/></linearGradient>
      <linearGradient id="neon-grad" x1="0" x2="1"><stop stopColor="#00f5d4"/><stop offset=".55" stopColor="#9b5de5"/><stop offset="1" stopColor="#f15bb5"/></linearGradient>
      <linearGradient id="mountain-grad" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#526487"/><stop offset="1" stopColor="#172541"/></linearGradient>
      <filter id="glow"><feGaussianBlur stdDeviation="5" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <rect width="760" height="230" fill="url(#sky-grad)"/>
    {index < 2 && <>
      <circle cx="590" cy="48" r="27" fill="#c7efff" opacity=".9" filter="url(#glow)"/>
      <path d="M0 180 115 65 180 130 280 28 395 153 500 72 625 170 760 85V230H0Z" fill="url(#mountain-grad)"/>
      <path d="m80 102 35-37 27 31-17-8-11 14-13-8Zm157-38 43-36 45 57-26-13-17 15-16-12Zm267 42 39-34 37 47-22-10-14 12-17-12Z" fill="#d9f4ff" opacity=".82"/>
      <path d="M0 190Q180 142 350 191T760 180V230H0Z" fill="#0a1930"/>
      <path d="M0 208Q180 173 360 205T760 193" fill="none" stroke="#00f5d4" strokeOpacity=".35" strokeWidth="2"/>
      {index === 0 ? <>
        <path d="M140 177Q200 120 260 177Z" fill="#c79a67" stroke="#ffe0a6" strokeWidth="3"/>
        <path d="M155 176Q200 145 245 176" fill="none" stroke="#6b453b" strokeWidth="4"/>
        <path d="M193 177V155Q200 146 207 155V177" fill="#142139"/>
        <path d="M200 122V102" stroke="#f5d28b" strokeWidth="3"/>
        <path d="M197 104h6" stroke="#f5d28b" strokeWidth="3"/>
        <path d="M315 190q18-18 34 0m-17-10v-10m-9 8-8-5m27 5 8-5" fill="none" stroke="#d7e6f5" strokeWidth="3" strokeLinecap="round"/>
        <path d="M415 190q15-14 30 0m-15-14v-9" fill="none" stroke="#d7e6f5" strokeWidth="3" strokeLinecap="round"/>
        <text x="35" y="205" fill="#f5d28b" fontSize="9" letterSpacing="3">АЛТАЙСКАЯ СТЕПЬ</text>
      </> : <>
        <path d="M0 0 230 150 340 80 470 150 620 45 760 140V0Z" fill="#d8edff" opacity=".18"/>
        <path d="M270 18Q340 88 410 126T600 190" fill="none" stroke="#dff6ff" strokeWidth="18" opacity=".72"/>
        <path d="M250 8Q325 80 397 120T620 180" fill="none" stroke="#9beaff" strokeWidth="3" opacity=".9"/>
        <ellipse cx="200" cy="188" rx="25" ry="13" fill="#b9c9d9"/>
        <path d="M178 185q-10-18-22-12m28 10 4-19m22 20 7-15" stroke="#dcecff" strokeWidth="4" fill="none" strokeLinecap="round"/>
        <path d="M510 175q15-20 32 0" stroke="#f15bb5" strokeWidth="3" fill="none" filter="url(#glow)"/>
        <text x="35" y="205" fill="#d7f4ff" fontSize="9" letterSpacing="3">СНЕЖНАЯ БУРЯ · СИСТЕМНАЯ ОШИБКА</text>
      </>}
    </>}
    {index === 2 && <>
      <path d="M0 180H760V230H0Z" fill="#101c37"/>
      {Array.from({length:18},(_,i)=><circle key={i} cx={(i*83+23)%760} cy={(i*47+17)%150} r={i%3===0?2:1} fill="#b6faff" opacity=".7"/>)}
      {[220,380,540].map((x,i)=><g key={x}>
        <rect x={x-43} y="48" width="86" height="145" rx="40" fill="#122b48" stroke="#51e7ed" strokeWidth="2"/>
        <rect x={x-33} y="58" width="66" height="125" rx="32" fill="#72dce8" opacity=".14"/>
        <path d={`M${x-24} 118q24-34 48 0v40q-24 20-48 0Z`} fill="#9eeeff" opacity=".35"/>
        <circle cx={x} cy="96" r="15" fill="#c4faff" opacity=".55"/>
        <path d={`M${x-23} 170h46`} stroke="#00f5d4" strokeWidth="3" filter="url(#glow)"/>
        <text x={x} y="211" fill="#8baacb" fontSize="8" textAnchor="middle">POD-0{i+1}</text>
      </g>)}
      <path d="M70 30H690M70 35H690" stroke="#9b5de5" strokeWidth="1" opacity=".6"/>
      <text x="35" y="20" fill="#75f6ed" fontSize="9" letterSpacing="3">CRYO LAB · YEAR 24XX</text>
    </>}
    {index >= 3 && <>
      <circle cx="630" cy="48" r="26" fill="#a1f8ff" opacity=".7" filter="url(#glow)"/>
      <path d="M0 195 80 130 160 195 250 95 330 195 430 70 520 195 620 100 760 190V230H0Z" fill="#111a35"/>
      {[30,120,215,310,405,500,595,685].map((x,i)=><g key={x}>
        <rect x={x} y={65+(i%3)*22} width={55+(i%2)*16} height={165-(i%3)*22} fill={i%2?"#182a4c":"#20234a"} stroke="#46517e" strokeWidth="1"/>
        {Array.from({length:5},(_,j)=><path key={j} d={`M${x+8} ${88+(i%3)*22+j*21}h${10+(j%2)*9}`} stroke={i%3===0?"#00f5d4":i%3===1?"#f15bb5":"#9b5de5"} strokeWidth="3" filter="url(#glow)"/>)}
      </g>)}
      <path d="M0 200H760" stroke="url(#neon-grad)" strokeWidth="3" filter="url(#glow)"/>
      <path d="M85 186 150 162 215 186M500 184 565 160 630 184" fill="none" stroke="#f5d46c" strokeWidth="2"/>
      <path d="M360 194q18-35 36 0m-18-23v-16m-10 8 10-8 10 8" fill="none" stroke="#00f5d4" strokeWidth="3"/>
      <text x="35" y="24" fill="#8af8ee" fontSize="9" letterSpacing="3">{index === 3 ? "NEO-ULUS · CITY GRID" : "YOUR DISTRICT · YOUR RULES"}</text>
      {index === 4 && <>
        <path d="M65 75 375 35 680 85 375 190Z" fill="#00f5d4" opacity=".07" stroke="#00f5d4" strokeWidth="2" strokeDasharray="7 5"/>
        {[160,260,375,485,585].map((x,i)=><g key={x}><circle cx={x} cy={105+(i%2)*28} r="8" fill="#f15bb5" filter="url(#glow)"/><path d={`M${x} ${105+(i%2)*28}l35 -25`} stroke="#9b5de5" strokeWidth="2"/></g>)}
      </>}
    </>}
    <rect x="0" y="0" width="760" height="230" fill="none" stroke="#7beef2" strokeOpacity=".24"/>
  </svg>;
}

export function Prologue({ onComplete }: { onComplete: () => void }) {
  const [index, setIndex] = useState(0);
  const scene = scenes[index];
  const last = index === scenes.length - 1;

  return <div className="prologue-backdrop" role="dialog" aria-modal="true" aria-label="Вступление NEON CITY">
    <div className="prologue-card">
      <div className={`prologue-sky scene-${index}`}>
        <SceneArt index={index} />
        <div className="prologue-scanlines" />
        <div className="prologue-sky-label">{scene.accent}</div>
        <div className="prologue-brand">NEON<span> CITY</span></div>
      </div>
      <div className="prologue-content">
        <div className="prologue-topline">
          <span>{scene.chapter}</span>
          <button className="prologue-skip" onClick={onComplete}>Пропустить</button>
        </div>
        <div className="prologue-progress" aria-label={`Сцена ${index + 1} из ${scenes.length}`}>
          {scenes.map((item, i) => <span key={item.chapter} className={i <= index ? "active" : ""} />)}
        </div>
        <h1>{scene.title}</h1>
        <p className="prologue-story">{scene.text}</p>
        <div className="batu-dialogue">
          <div className="batu-avatar">Б</div>
          <div><strong>БАТУ · НУКЕР, СОВЕТНИК, СПЕЦИАЛИСТ ПО НАЛОГАМ</strong><p>{scene.batu}</p></div>
        </div>
        <div className="prologue-actions">
          <span>{String(index + 1).padStart(2, "0")} / {String(scenes.length).padStart(2, "0")}</span>
          <button onClick={() => last ? onComplete() : setIndex(value => value + 1)}>
            {last ? "Войти в Нео-Улус" : "Далее"}<span aria-hidden="true"> →</span>
          </button>
        </div>
      </div>
    </div>
  </div>;
}

type BatuCompanionProps = {
  credits: number | null;
  selectedPlot: { plotNumber: number; landType: string; basePrice: number; ownerId: string | null } | null;
  ownPlotCount: number;
  availablePlotCount: number;
  onlineCount: number;
  demoMode: boolean;
  activeZone: string | null;
  hasMoved: boolean;
  builtCount: number;
};

export function BatuCompanion({ credits, selectedPlot, ownPlotCount, availablePlotCount, onlineCount, demoMode, activeZone, hasMoved, builtCount }: BatuCompanionProps) {
  const [open, setOpen] = useState(false);
  const [nearby, setNearby] = useState(false);
  const [eventNotice, setEventNotice] = useState<string | null>(null);
  useEffect(() => {
    const openBatu = () => { setEventNotice(null); setNearby(false); setOpen(true); };
    const greetPlayer = () => { setEventNotice(null); setNearby(true); setOpen(true); };
    const announceMilestone = (event: Event) => {
      const detail = (event as CustomEvent<{ milestone: number; title: string }>).detail;
      if (!detail) return;
      const reactions: Record<number, string> = {
        25: "Четверть общего дела позади! Нео-Улус начинает просыпаться.",
        50: "Половина пути пройдена. Даже мой старый як уже бы начал гордиться.",
        75: "Три четверти цели! Поднажмём — осталось совсем немного.",
        100: "Город справился! Общая цель достигнута. Награда ждёт каждого, кто внёс вклад."
      };
      setEventNotice(`${detail.title}: ${reactions[detail.milestone] ?? "Городское событие продвигается!"}`);
      setNearby(false);
      setOpen(true);
    };
    window.addEventListener("neon:batu-interact", openBatu);
    window.addEventListener("neon:batu-nearby", greetPlayer);
    window.addEventListener("neon:city-event-milestone", announceMilestone);
    return () => {
      window.removeEventListener("neon:batu-interact", openBatu);
      window.removeEventListener("neon:batu-nearby", greetPlayer);
      window.removeEventListener("neon:city-event-milestone", announceMilestone);
    };
  }, []);
  const canAfford = !!selectedPlot && credits !== null && credits >= selectedPlot.basePrice;
  let advice = "Нойон, осмотрись. Город большой, но земля здесь не бесконечная — в отличие от аппетитов застройщиков.";
  let task = "Выбери свой первый участок";
  let detail = "Нажми на свободную клетку карты: покажу её номер, тип и цену. Сначала считаем, потом покупаем.";
  if (selectedPlot?.ownerId) {
    advice = `Участок #${selectedPlot.plotNumber} уже занят. Не беда: хороший купец не спорит с реестром — он ищет следующую возможность.`;
    task = "Найти свободную землю";
    detail = `Свободных участков сейчас: ${availablePlotCount}. Выбирай участок со статусом AVAILABLE.`;
  } else if (selectedPlot && canAfford) {
    advice = `Вот это разговор! Участок #${selectedPlot.plotNumber} стоит ${selectedPlot.basePrice.toLocaleString("ru-RU")} Credits. После покупки в казне останется ${(credits! - selectedPlot.basePrice).toLocaleString("ru-RU")}.`;
    task = "Участок выбран — решение за тобой";
    detail = "Проверь тип земли и цену в карточке участка. Покупка произойдёт только после твоего подтверждения.";
  } else if (selectedPlot && !canAfford) {
    advice = `Участок #${selectedPlot.plotNumber} пока не по карману. Даже нойону не стыдно начать с малого.`;
    task = "Подобрать участок по бюджету";
    detail = `Цена: ${selectedPlot.basePrice.toLocaleString("ru-RU")} Credits. Текущий баланс: ${(credits ?? 0).toLocaleString("ru-RU")}.`;
  } else if (ownPlotCount > 0) {
    advice = `У тебя уже ${ownPlotCount} участок(ов). Теперь пора думать о застройке — земля сама по себе налогов не платит, а вот расходы приносит.`;
    task = "Расширить владения или готовить застройку";
    detail = `В твоём владении: ${ownPlotCount}. Свободно на рынке: ${availablePlotCount}.`;
  } else if (availablePlotCount === 0) {
    advice = "Все участки разобрали. Похоже, в этом городе купцы просыпаются раньше нойонов.";
    task = "Следить за рынком земли";
    detail = "Свободных участков сейчас нет. Следующий этап добавит аренду и аукционы.";
  } else if (activeZone === "steppe") {
    advice = "Степные окраины — спокойное место для старта. Здесь разумно начинать с жилья и не тратить всю казну на красивый фасад.";
    task = "Освоить жилой район";
    detail = "Ищи доступный участок в верхней левой части карты. Начни с доступной земли и оставь резерв Credits.";
  } else if (activeZone === "forge") {
    advice = "Кузница — сердце производства. Здесь нужны фабрики и энергия. Без ресурсов даже самый грозный нойон не запустит конвейер.";
    task = "Подготовить производственную площадку";
    detail = "Выбирай свободный участок в нижней левой части карты. Для производственной цепочки позже понадобятся энергия и сырьё.";
  } else if (activeZone === "trade") {
    advice = "Торговый тракт живёт оборотом. Магазин хорош там, где покупатели проходят мимо, а товары не залеживаются на складе.";
    task = "Найти место под торговлю";
    detail = "Осмотри свободные участки в верхней правой части карты. Сравни цену земли с будущими расходами на торговлю.";
  } else if (activeZone === "neon") {
    advice = "Неоновый центр — витрина города и дорогая территория. Здесь престиж стоит дорого, поэтому сначала укрепи доходы.";
    task = "Оценить премиальную землю";
    detail = "Свободные участки находятся в нижней правой части карты. Не вкладывай весь капитал в одну точку.";
  }
  let tutorialStep = 0;
  if (hasMoved) tutorialStep = 1;
  if (ownPlotCount > 0) tutorialStep = 2;
  if (builtCount > 0) tutorialStep = 3;
  if (tutorialStep < 3) {
    const lessons = [
      { title: "Осмотреть Нео-Улус", detail: "Переместись на одну клетку клавишами WASD или стрелками. Так ты освоишь управление персонажем." },
      { title: "Приобрести первый участок", detail: "Выбери свободную клетку на карте и нажми «Купить участок». Цена спишется из казны." },
      { title: "Построить первое здание", detail: "Выбери свой участок и построй доступное здание. Стоимость спишется из Credits." }
    ];
    task = lessons[tutorialStep].title;
    detail = lessons[tutorialStep].detail;
    advice = tutorialStep === 0
      ? "Начнём с малого, нойон. Пройдись по городу — я покажу, где лучше заложить основу будущей империи."
      : tutorialStep === 1
        ? "Отлично, ты освоился на улицах. Теперь нужна своя земля. Не покупай первый попавшийся участок — проверь цену."
        : "Земля есть! Но пустой участок не приносит пользы. Поставим первое здание и начнём превращать владение в дело.";
  } else {
    task = "Первое строительство завершено";
    detail = "Обучение пройдено. Осваивай районы, расширяй владения и развивай город.";
    advice = "Вот теперь ты настоящий основатель Нео-Улуса. Первый участок и первое здание — начало большого дела.";
  }
  if (nearby) {
    advice = "Эй, нойон! Вот и ты. Я как раз проверял улицы — патруль без происшествий. Давай продолжим наше обучение.";
  }
  if (eventNotice) {
    advice = eventNotice;
    task = "Городское событие обновлено";
    detail = "Открой карточку общего события, чтобы увидеть прогресс, участников и доступность награды.";
  }

  return <div className="batu-companion">
    {open && <section className="batu-panel" aria-label="Советы Бату">
      <div className="batu-panel-head">
        <div className="batu-avatar">Б</div>
        <div><strong>БАТУ</strong><small>ТВОЙ СОВЕТНИК ПО НЕО-УЛУСУ</small></div>
        <button className="batu-close" onClick={() => setOpen(false)} aria-label="Закрыть">×</button>
      </div>
      <p>{advice}</p>
      <div className="batu-stats">
        <span><small>КАЗНА</small><strong>{credits === null ? "—" : credits.toLocaleString("ru-RU")}</strong></span>
        <span><small>ЗЕМЛЯ</small><strong>{ownPlotCount} / {availablePlotCount}</strong></span>
        <span><small>В ГОРОДЕ</small><strong>{onlineCount}</strong></span>
      </div>
      <div className="batu-task">
        <small>ОБУЧЕНИЕ · ЭТАП {tutorialStep < 3 ? tutorialStep + 1 : 3} / 3</small>
        <strong>{task}</strong>
        <span>{detail}</span>
      </div>
      <div className="batu-quote">{demoMode ? "Тестовый режим: покупки сохраняются только в этом браузере." : "«Сначала земля, потом юрта. Сначала экономика, потом золотой трон»."}</div>
    </section>}
    <button className="batu-launcher" onClick={() => setOpen(value => !value)} aria-expanded={open}>
      <span className="batu-launcher-avatar">Б</span>
      <span>Бату <small>советник</small></span>
      <span className="batu-launcher-dot" />
    </button>
  </div>;
}
