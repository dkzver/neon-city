import { useState } from "react";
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

export function Prologue({ onComplete }: { onComplete: () => void }) {
  const [index, setIndex] = useState(0);
  const scene = scenes[index];
  const last = index === scenes.length - 1;

  return <div className="prologue-backdrop" role="dialog" aria-modal="true" aria-label="Вступление NEON CITY">
    <div className="prologue-card">
      <div className="prologue-sky">
        <div className="prologue-moon" />
        <div className="prologue-ridge ridge-one" />
        <div className="prologue-ridge ridge-two" />
        <div className="prologue-yurt"><span /></div>
        <div className="prologue-neon-line" />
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
            {last ? "Войти в Нео-Улус" : "Далее"}
            <span aria-hidden="true"> →</span>
          </button>
        </div>
      </div>
    </div>
  </div>;
}

export function BatuCompanion() {
  const [open, setOpen] = useState(false);
  return <div className="batu-companion">
    {open && <section className="batu-panel" aria-label="Советы Бату">
      <div className="batu-panel-head">
        <div className="batu-avatar">Б</div>
        <div><strong>БАТУ</strong><small>ТВОЙ СОВЕТНИК ПО НЕО-УЛУСУ</small></div>
        <button className="batu-close" onClick={() => setOpen(false)} aria-label="Закрыть">×</button>
      </div>
      <p>Нойон, осмотрись. Город большой, но земля здесь не бесконечная — в отличие от аппетитов застройщиков.</p>
      <div className="batu-task">
        <small>ПЕРВОЕ ПОРУЧЕНИЕ</small>
        <strong>Выбери свой первый участок</strong>
        <span>Изучи расположение и стоимость земли на карте. Не торопись: даже хану полезно читать договор.</span>
      </div>
      <div className="batu-quote">«Сначала земля, потом юрта. Сначала экономика, потом золотой трон».</div>
    </section>}
    <button className="batu-launcher" onClick={() => setOpen(value => !value)} aria-expanded={open}>
      <span className="batu-launcher-avatar">Б</span>
      <span>Бату <small>советник</small></span>
      <span className="batu-launcher-dot" />
    </button>
  </div>;
}
