import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Copy, Dices, Lock, RefreshCw, Unlock, X } from 'lucide-react';

interface Props {
  onClose: () => void;
}

const ROLES = [
  'Сонний алхімік',
  'Кібер-листоноша',
  'Вартовий маяка',
  'Космічний картограф',
  'Лісовий кравець',
  'Примарний бариста',
  'Механічний ворон',
  'Відьма-ботанік',
  'Детектив у плащі',
  'Кіт-бібліотекар',
  'Збирач хмар',
  'Мандрівний годинникар',
  'Вуличний ілюзіоніст',
  'Пілот дирижабля',
  'Нічний радіоведучий',
  'Музикант-автомат',
  'Хранитель ключів',
  'Юний некромант',
  'Лицар без шолома',
  'Садівник бонсаїв',
  'Скелет-художник',
  'Охоронець снів',
  'Підводний археолог',
  'Продавець спогадів',
  'Дракон-кондитер',
  'Монах із ліхтарем',
  'Кібер-самурай',
  'Фея паперових літачків',
  'Сліпий оракул',
  'Астролог на даху',
  'Мисливець на привидів',
  'Капітан паперового човна',
  'Архітектор лабіринтів',
  'Ремісник-лялькар',
  'Мандрівник між світами',
  'Сова-архіваріус',
  'Світлячковий пастух',
  'Принц у піжамі',
  'Робот-садівник',
  'Дівчинка з парасолькою',
];

const SCENES = [
  'лагодить старий радіоприймач у теплиці під дощем',
  'записує сновидіння на касету на даху трамваю',
  'варить зілля з неонових грибів у нічному кіоску',
  'шукає зниклу зірку на горищі обсерваторії',
  'п’є гаряче какао на краю пухнастої хмари',
  'малює карту забутої станції метро',
  'ловить падаючі ліхтарики сачком біля річки',
  'грає в шахи з власною тінню при свічці',
  'пересаджує кришталеву квітку в розбитий чайник',
  'читає таємний лист у порожньому кінотеатрі',
  'запускає паперові кораблики в калюжі зоряного неба',
  'налаштовує телескоп на балконі старої багатоповерхівки',
  'несе величезний рюкзак із книгами крізь туманний ліс',
  'годує світних койових риб у закинутому фонтані',
  'сушить чарівні плащі на мотузці над проваллям',
  'пише графіті на стіні космічної станції',
  'гріє руки біля багаття з кольорових іскор',
  'збирає пазл із уламків старого дзеркала',
  'дрімає серед стосів старих коміксів і скетчбуків',
  'готує рамен на візку посеред неонової вулиці',
  'вимірює тінь старого дуба мідним компасом',
  'слухає шум моря в гігантській мушлі на пустельній зупинці',
  'розвішує гірлянди між рогами сплячого оленя',
  'шукає правильний ключ серед сотень підвішених замків',
  'перемальовує візерунки інею на вікні нічного потяга',
  'ховається від зливи під величезним листком лотоса',
  'заводить старий грамофон посеред квіткового поля',
  'сортує баночки з блискітками та пилом комет',
  'спостерігає за китом, що пливе над дахами міста',
  'пише щоденник на березі фіолетового озера',
];

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const color = light - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function generatePalette(count: number): string[] {
  const baseHue = Math.floor(Math.random() * 360);
  const mode = Math.floor(Math.random() * 4);
  const colors: string[] = [];

  for (let i = 0; i < count; i++) {
    let h = baseHue;
    if (mode === 0) {
      h = baseHue + i * 24;
    } else if (mode === 1) {
      h = baseHue + (i % 2 === 0 ? i * 14 : 180 + i * 12);
    } else if (mode === 2) {
      h = baseHue + (i % 3) * 120 + Math.floor(i / 3) * 18;
    } else {
      const offsets = [0, 150, 210, 30, 180, 330];
      h = baseHue + offsets[i % offsets.length];
    }

    const s = 48 + Math.floor(Math.random() * 38);
    const lBase = 24 + (i / Math.max(1, count - 1)) * 56;
    const l = Math.max(18, Math.min(86, Math.round(lBase + (Math.random() * 10 - 5))));
    colors.push(hslToHex(h, s, l));
  }
  return colors;
}

function pickRandom<T>(arr: T[], exclude?: T): T {
  if (arr.length <= 1) return arr[0];
  let next = arr[Math.floor(Math.random() * arr.length)];
  if (exclude !== undefined && next === exclude) {
    next = arr[(arr.indexOf(next) + 1 + Math.floor(Math.random() * (arr.length - 1))) % arr.length];
  }
  return next;
}

function buildTextStrip(pool: string[], current: string, target: string, count = 14): string[] {
  const strip = [current];
  for (let i = 0; i < count - 2; i++) {
    strip.push(pickRandom(pool));
  }
  strip.push(target);
  return strip;
}

function buildPaletteStrip(current: string[], target: string[], count = 12): string[][] {
  const strip: string[][] = [current];
  for (let i = 0; i < count - 2; i++) {
    strip.push(generatePalette(target.length));
  }
  strip.push(target);
  return strip;
}

function TextSlotDrum({
  strip,
  spinKey,
  durationMs,
  rowHeight,
  textClassName,
}: {
  strip: string[];
  spinKey: number;
  durationMs: number;
  rowHeight: number;
  textClassName: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const targetY = -((strip.length - 1) * rowHeight);
    if (spinKey === 0 || strip.length <= 1) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${targetY}px)`;
      return;
    }
    el.style.transition = 'none';
    el.style.transform = 'translateY(0px)';
    // Force reflow so browser registers the 0px start before animating
    void el.offsetHeight;
    el.style.transition = `transform ${durationMs}ms cubic-bezier(0.14, 0.88, 0.24, 1)`;
    el.style.transform = `translateY(${targetY}px)`;
  }, [spinKey, strip, durationMs, rowHeight]);

  return (
    <div
      className="relative overflow-hidden rounded-xl bg-[#F3ECE3] border border-[#EAE1D7]"
      style={{
        height: `${rowHeight}px`,
        boxShadow: 'inset 0 6px 12px -4px rgba(0,0,0,0.3), inset 0 -6px 12px -4px rgba(0,0,0,0.3)',
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 z-10 rounded-xl"
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.28) 0%, rgba(0,0,0,0.04) 24%, rgba(255,255,255,0.06) 50%, rgba(0,0,0,0.04) 76%, rgba(0,0,0,0.28) 100%)',
        }}
      />

      <div ref={trackRef}>
        {strip.map((item, idx) => (
          <div
            key={`${idx}-${item}`}
            className={`px-3 flex items-center justify-center text-center ${textClassName}`}
            style={{ height: `${rowHeight}px` }}
          >
            <span className="line-clamp-2">{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PaletteSlotDrum({
  strip,
  spinKey,
  durationMs,
  palette,
  spinning,
  copiedHex,
  onCopyHex,
}: {
  strip: string[][];
  spinKey: number;
  durationMs: number;
  palette: string[];
  spinning: boolean;
  copiedHex: string | null;
  onCopyHex: (hex: string) => void;
}) {
  const rowHeight = 52;
  const trackRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const targetY = -((strip.length - 1) * rowHeight);
    if (spinKey === 0 || strip.length <= 1) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${targetY}px)`;
      return;
    }
    el.style.transition = 'none';
    el.style.transform = 'translateY(0px)';
    void el.offsetHeight;
    el.style.transition = `transform ${durationMs}ms cubic-bezier(0.14, 0.88, 0.24, 1)`;
    el.style.transform = `translateY(${targetY}px)`;
  }, [spinKey, strip, durationMs]);

  return (
    <div className="space-y-1.5">
      {/* Single unified palette drum */}
      <div
        className="relative overflow-hidden rounded-xl bg-[#F3ECE3] border border-[#EAE1D7]"
        style={{
          height: `${rowHeight}px`,
          boxShadow: 'inset 0 6px 12px -4px rgba(0,0,0,0.35), inset 0 -6px 12px -4px rgba(0,0,0,0.35)',
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 z-10 rounded-xl"
          style={{
            background:
              'linear-gradient(180deg, rgba(0,0,0,0.28) 0%, transparent 26%, rgba(255,255,255,0.12) 50%, transparent 74%, rgba(0,0,0,0.28) 100%)',
          }}
        />
        <div ref={trackRef}>
          {strip.map((rowColors, rowIdx) => (
            <div
              key={rowIdx}
              className="flex items-center gap-1.5 px-1.5 w-full"
              style={{ height: `${rowHeight}px` }}
            >
              {rowColors.map((hex, colIdx) => (
                <button
                  key={`${rowIdx}-${colIdx}`}
                  type="button"
                  onClick={() => rowIdx === strip.length - 1 && onCopyHex(hex)}
                  className="flex-1 h-9 rounded-lg border border-black/15 cursor-pointer"
                  style={{ backgroundColor: hex }}
                  title={`Скопіювати ${hex}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Staggered HEX labels row */}
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${palette.length}, minmax(0, 1fr))` }}
      >
        {palette.map((hex, i) => (
          <button
            key={`${spinKey}-${i}-${hex}`}
            type="button"
            onClick={() => onCopyHex(hex)}
            className="text-center text-[9px] font-extrabold text-[#6F6680] hover:text-[#5B4196] tracking-tight transition cursor-pointer"
            style={{
              opacity: spinning ? 0.35 : 1,
              transitionDelay: spinning ? '0ms' : `${i * 45}ms`,
            }}
            title={`Скопіювати ${hex}`}
          >
            {copiedHex === hex ? 'OK!' : hex}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MiniArtotronModal({ onClose }: Props) {
  const [role, setRole] = useState(() => pickRandom(ROLES));
  const [scene, setScene] = useState(() => pickRandom(SCENES));
  const [colorCount, setColorCount] = useState<number>(4);
  const [palette, setPalette] = useState<string[]>(() => generatePalette(4));

  const [roleStrip, setRoleStrip] = useState<string[]>(() => [role]);
  const [sceneStrip, setSceneStrip] = useState<string[]>(() => [scene]);
  const [paletteStrip, setPaletteStrip] = useState<string[][]>(() => [palette]);

  const [roleSpinKey, setRoleSpinKey] = useState(0);
  const [sceneSpinKey, setSceneSpinKey] = useState(0);
  const [paletteSpinKey, setPaletteSpinKey] = useState(0);

  const [lockRole, setLockRole] = useState(false);
  const [lockScene, setLockScene] = useState(false);
  const [lockPalette, setLockPalette] = useState(false);

  const [spinRole, setSpinRole] = useState(false);
  const [spinScene, setSpinScene] = useState(false);
  const [spinPalette, setSpinPalette] = useState(false);

  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);

  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
    };
  }, []);

  const triggerRoleSpin = (duration = 800) => {
    const next = pickRandom(ROLES, role);
    setRoleStrip(buildTextStrip(ROLES, role, next, 14));
    setRole(next);
    setRoleSpinKey((k) => k + 1);
    setSpinRole(true);
    const t = window.setTimeout(() => setSpinRole(false), duration + 30);
    timersRef.current.push(t);
  };

  const triggerSceneSpin = (duration = 1100) => {
    const next = pickRandom(SCENES, scene);
    setSceneStrip(buildTextStrip(SCENES, scene, next, 16));
    setScene(next);
    setSceneSpinKey((k) => k + 1);
    setSpinScene(true);
    const t = window.setTimeout(() => setSpinScene(false), duration + 30);
    timersRef.current.push(t);
  };

  const triggerPaletteSpin = (nextCount = colorCount, duration = 1350) => {
    const nextPal = generatePalette(nextCount);
    setPaletteStrip(buildPaletteStrip(palette, nextPal, 14));
    setPalette(nextPal);
    setPaletteSpinKey((k) => k + 1);
    setSpinPalette(true);
    const t = window.setTimeout(() => setSpinPalette(false), duration + 30);
    timersRef.current.push(t);
  };

  const isAnySpinning = spinRole || spinScene || spinPalette;

  const rollAll = () => {
    if (isAnySpinning) return;
    if (!lockRole) triggerRoleSpin(800);
    if (!lockScene) triggerSceneSpin(1100);
    if (!lockPalette) triggerPaletteSpin(colorCount, 1350);
  };

  const handleColorCountChange = (nextCount: number) => {
    setColorCount(nextCount);
    if (!lockPalette && !spinPalette) {
      triggerPaletteSpin(nextCount, 700);
    }
  };

  const copyHex = (hex: string) => {
    navigator.clipboard?.writeText(hex).catch(() => {});
    setCopiedHex(hex);
    window.setTimeout(() => setCopiedHex((curr) => (curr === hex ? null : curr)), 1200);
  };

  const copyFullIdea = () => {
    const text = `Ідея для арту:\n• Хто: ${role}\n• Що робить / де: ${scene}\n• Палітра: ${palette.join(', ')}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedAll(true);
    window.setTimeout(() => setCopiedAll(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl bg-[#FBF7F2] border border-[#EAE1D7] shadow-2xl overflow-hidden flex flex-col p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean MOKI Modal Header */}
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EDE6F7] border border-[#EAE1D7] text-[#5B4196] text-[11px] font-extrabold uppercase tracking-wider">
            <Dices className={`w-3.5 h-3.5 ${isAnySpinning ? 'animate-spin' : ''}`} />
            Міні-Артотрон
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EDE6F7] hover:bg-[#E1D5F4] text-[#5B4196] flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-center text-xs font-semibold text-[#6F6680]">
          Крути барабан, комбінуй та лови ідею для скетчу
        </p>

        {/* Role Drum */}
        <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8C829E]">
              Хто / Роль
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLockRole((v) => !v)}
                className={`p-1 rounded-lg transition cursor-pointer ${
                  lockRole ? 'bg-[#F3B76B]/25 text-[#D28A2E]' : 'text-[#8C829E] hover:bg-[#EDE6F7]'
                }`}
                title={lockRole ? 'Розблокувати' : 'Закріпити'}
              >
                {lockRole ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                disabled={lockRole || spinRole}
                onClick={() => triggerRoleSpin(700)}
                className="p-1 rounded-lg text-[#6C53A8] hover:bg-[#EDE6F7] disabled:opacity-35 cursor-pointer"
                title="Оновити роль"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${spinRole ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
          <TextSlotDrum
            strip={roleStrip}
            spinKey={roleSpinKey}
            durationMs={800}
            rowHeight={48}
            textClassName="text-sm font-extrabold text-[#2B243A]"
          />
        </div>

        {/* Scene / Action Drum */}
        <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8C829E]">
              Місце / Дія
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLockScene((v) => !v)}
                className={`p-1 rounded-lg transition cursor-pointer ${
                  lockScene ? 'bg-[#F3B76B]/25 text-[#D28A2E]' : 'text-[#8C829E] hover:bg-[#EDE6F7]'
                }`}
                title={lockScene ? 'Розблокувати' : 'Закріпити'}
              >
                {lockScene ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                disabled={lockScene || spinScene}
                onClick={() => triggerSceneSpin(900)}
                className="p-1 rounded-lg text-[#6C53A8] hover:bg-[#EDE6F7] disabled:opacity-35 cursor-pointer"
                title="Оновити сцену"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${spinScene ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
          <TextSlotDrum
            strip={sceneStrip}
            spinKey={sceneSpinKey}
            durationMs={1100}
            rowHeight={60}
            textClassName="text-xs font-bold text-[#2B243A] leading-snug"
          />
        </div>

        {/* Unified Color Palette Drum */}
        <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8C829E]">
                Палітра
              </span>
              <div className="flex items-center gap-0.5 bg-[#F3ECE3] rounded-lg p-0.5">
                {[3, 4, 5, 6].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleColorCountChange(cnt)}
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold cursor-pointer transition ${
                      colorCount === cnt
                        ? 'bg-[#6C53A8] text-white'
                        : 'text-[#6F6680] hover:text-[#2B243A]'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLockPalette((v) => !v)}
                className={`p-1 rounded-lg transition cursor-pointer ${
                  lockPalette ? 'bg-[#F3B76B]/25 text-[#D28A2E]' : 'text-[#8C829E] hover:bg-[#EDE6F7]'
                }`}
                title={lockPalette ? 'Розблокувати' : 'Закріпити'}
              >
                {lockPalette ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                disabled={lockPalette || spinPalette}
                onClick={() => triggerPaletteSpin(colorCount, 950)}
                className="p-1 rounded-lg text-[#6C53A8] hover:bg-[#EDE6F7] disabled:opacity-35 cursor-pointer"
                title="Нова палітра"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${spinPalette ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <PaletteSlotDrum
            strip={paletteStrip}
            spinKey={paletteSpinKey}
            durationMs={1350}
            palette={palette}
            spinning={spinPalette}
            copiedHex={copiedHex}
            onCopyHex={copyHex}
          />
        </div>

        {/* Actions */}
        <div className="flex gap-2 pt-0.5">
          <button
            type="button"
            disabled={isAnySpinning}
            onClick={rollAll}
            className="flex-1 py-2.5 rounded-xl bg-[#6C53A8] hover:bg-[#5B4196] active:scale-[0.98] disabled:opacity-75 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <Dices className={`w-4 h-4 ${isAnySpinning ? 'animate-spin' : ''}`} />
            {isAnySpinning ? 'Крутимо...' : 'Крутити барабан'}
          </button>
          <button
            type="button"
            onClick={copyFullIdea}
            className="px-3.5 py-2.5 rounded-xl bg-[#EDE6F7] hover:bg-[#E1D5F4] text-[#5B4196] font-extrabold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
            title="Скопіювати ідею"
          >
            {copiedAll ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            {copiedAll ? 'Скопійовано' : 'Копія'}
          </button>
        </div>
      </div>
    </div>
  );
}
