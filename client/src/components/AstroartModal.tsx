import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { api } from '../api';
import { haptic, hapticSuccess } from '../telegram';

interface LeaderRow {
  rank: number;
  user_id: number;
  display_name: string;
  score: number;
}

interface MeBoard {
  rank: number | null;
  display_name: string;
  score: number;
  achievement_unlocked: boolean;
  reward_tier: number;
}

interface Props {
  onClose: () => void;
}

type ScreenMode = 'menu' | 'playing' | 'gameover';
type BossVariant = 'artblock' | 'procrastination' | 'scary_ai' | 'deadline';

const BOSS_ORDER: BossVariant[] = ['artblock', 'procrastination', 'scary_ai', 'deadline'];

const BOSS_META: Record<BossVariant, { name: string; color: string; accent: string }> = {
  artblock: { name: 'Артблок', color: '#8B5CF6', accent: '#C4B5FD' },
  procrastination: { name: 'Прокрастинація', color: '#F59E0B', accent: '#FDE68A' },
  scary_ai: { name: 'Страшний ШІ', color: '#10B981', accent: '#6EE7B7' },
  deadline: { name: 'Дедлайн', color: '#EF4444', accent: '#FCA5A5' },
};

interface Star {
  x: number;
  y: number;
  speed: number;
  size: number;
  alpha: number;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fromEnemy?: boolean;
  color: string;
  r: number;
}

interface Enemy {
  id: number;
  kind: 'asteroid' | 'wedge' | 'sine' | 'mini' | 'boss';
  bossVariant?: BossVariant;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  rot: number;
  rotSpeed: number;
  phase: number;
  baseX: number;
  shootCd: number;
  spawnCd: number;
  points: number;
  verts?: number[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface PowerUp {
  x: number;
  y: number;
  vy: number;
  kind: 'triple' | 'shield' | 'heal';
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
}

interface RewardCrate {
  tier: 1 | 2 | 3;
  x: number;
  y: number;
  vy: number;
  phase: number;
}

const REWARD_THRESHOLDS: Record<1 | 2 | 3, number> = {
  1: 1000,
  2: 2500,
  3: 5000,
};

const REWARD_TITLES: Record<1 | 2 | 3, string> = {
  1: 'Секретна ачівка "Астроарт"',
  2: 'Бейдж "Астроарт" для профілю',
  3: 'Скін профілю "Астроарт"',
};

function StarPathMiniMap({ tier, activeTier }: { tier: number; activeTier?: 1 | 2 | 3 | null }) {
  const highlighted = activeTier !== undefined && activeTier !== null ? activeTier : Math.min(3, Math.max(0, tier));
  return (
    <div className="w-full py-1">
      <div className="relative grid grid-cols-[40px_1fr_1fr_1fr] items-center">
        {/* Dashed star path line starting from position 0 to chest 3 */}
        <div className="pointer-events-none absolute left-5 right-6 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-white/55 z-0" />

        {/* Position 0 (Start point before 1st chest) */}
        <div className="relative z-10 flex flex-col items-center">
          <div className="h-9 mb-1" />
          <div className="h-10 flex items-center justify-center">
            <span className="w-2 h-2 rounded-full bg-white/80" />
          </div>
          <div className="h-11 flex flex-col items-center justify-start mt-1">
            {highlighted === 0 && (
              <>
                <img
                  src="/astroart/arrow_up.svg"
                  alt=""
                  className="w-2.5 h-2.5 object-contain brightness-0 invert"
                  loading="lazy" decoding="async"
                />
                <img
                  src="/achieves/astroart.svg"
                  alt="Старт"
                  className="w-6 h-6 object-contain brightness-0 invert mt-0.5"
                  loading="lazy" decoding="async"
                />
              </>
            )}
          </div>
        </div>

        {([1, 2, 3] as const).map((step) => {
          const isOpen = tier >= step;
          const isCurrent = highlighted === step;
          return (
            <div key={step} className="relative z-10 flex flex-col items-center">
              {/* Top reward icon above opened chest */}
              <div className="h-9 flex items-center justify-center mb-1">
                {isOpen ? (
                  step === 1 ? (
                    <img
                      src="/achieves/astroart.svg"
                      alt="Ачівка"
                      className="w-7 h-7 object-contain brightness-0 invert drop-shadow-[0_0_8px_rgba(255,255,255,0.55)]"
                      loading="lazy" decoding="async"
                    />
                  ) : step === 2 ? (
                    <img
                      src="/badges/badge_astroart.svg"
                      alt="Бейдж"
                      className="w-8 h-8 object-contain drop-shadow-[0_0_8px_rgba(250,204,21,0.5)]"
                      loading="lazy" decoding="async"
                    />
                  ) : (
                    <span className="text-2xl leading-none text-white drop-shadow-[0_0_10px_rgba(250,204,21,0.85)]">
                      ★
                    </span>
                  )
                ) : (
                  <div className="w-7 h-7" />
                )}
              </div>

              {/* Chest icon */}
              <div className="w-11 h-10 rounded-xl bg-[#1F1A2B] flex items-center justify-center">
                <img
                  src={isOpen ? '/astroart/case_open.svg' : '/astroart/case_close.svg'}
                  alt={isOpen ? 'Відкритий кейс' : 'Закритий кейс'}
                  className={`w-10 h-10 object-contain brightness-0 invert transition ${
                    isOpen ? 'opacity-100 drop-shadow-[0_0_8px_rgba(250,204,21,0.45)]' : 'opacity-60'
                  }`}
                  loading="lazy" decoding="async"
                />
              </div>

              {/* Bottom rocket pointer under current milestone */}
              <div className="h-11 flex flex-col items-center justify-start mt-1">
                {isCurrent && (
                  <>
                    <img
                      src="/astroart/arrow_up.svg"
                      alt=""
                      className="w-2.5 h-2.5 object-contain brightness-0 invert"
                      loading="lazy" decoding="async"
                    />
                    <img
                      src="/achieves/astroart.svg"
                      alt="Ви тут"
                      className="w-6 h-6 object-contain brightness-0 invert mt-0.5"
                      loading="lazy" decoding="async"
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AstroartModal({ onClose }: Props) {
  const [mode, setMode] = useState<ScreenMode>('menu');
  const [paused, setPaused] = useState(false);
  const [leaders, setLeaders] = useState<LeaderRow[]>([]);
  const [meBoard, setMeBoard] = useState<MeBoard | null>(null);
  const [loadingBoard, setLoadingBoard] = useState(true);

  // HUD state
  const [score, setScore] = useState(0);
  const [hp, setHp] = useState(2);
  const [hasShield, setHasShield] = useState(false);
  const [tripleLeft, setTripleLeft] = useState(0);
  const [bossHud, setBossHud] = useState<{ name: string; pct: number; color: string } | null>(null);
  const [crateNotice, setCrateNotice] = useState(false);
  const [activeRewardPopup, setActiveRewardPopup] = useState<1 | 2 | 3 | null>(null);
  const [lastResult, setLastResult] = useState<{ score: number; isNewRecord: boolean } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  const rewardCruiseRef = useRef(false);
  rewardCruiseRef.current = activeRewardPopup !== null;
  const rewardTierRef = useRef(0);
  rewardTierRef.current = meBoard?.reward_tier ?? 0;

  const loadLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      const res = await api.getAstroartLeaderboard();
      setLeaders(res.leaders);
      setMeBoard(res.me);
    } catch {
      // Ignore transient error
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const claimCrateInFlight = useCallback(async (curScore: number, durationSec: number, pickedTier: 1 | 2 | 3) => {
    setCrateNotice(false);
    setBossHud(null);
    setActiveRewardPopup(pickedTier);
    rewardTierRef.current = Math.max(rewardTierRef.current, pickedTier);
    hapticSuccess();

    try {
      const res = await api.submitAstroartScore(curScore, durationSec, pickedTier);
      setLeaders(res.leaders);
      setMeBoard(res.me);
      if (res.newly_unlocked_tier > 0) {
        const toastMsg =
          res.newly_unlocked_tier === 1
            ? '🚀 Відкрито секретну ачівку "Астроарт"!'
            : res.newly_unlocked_tier === 2
            ? '🏅 Відкрито бейдж "Астроарт"!'
            : '✨ Відкрито скін профілю "Астроарт"!';
        window.dispatchEvent(new CustomEvent('moki:achievement-unlocked', { detail: { text: toastMsg } }));
      }
    } catch {
      // Non-blocking
    }
  }, []);

  const finishRun = useCallback(async (finalScore: number, durationSec: number) => {
    setBossHud(null);
    setCrateNotice(false);
    setActiveRewardPopup(null);
    setMode('gameover');
    haptic('heavy');
    try {
      const res = await api.submitAstroartScore(finalScore, durationSec, 0);
      setLeaders(res.leaders);
      setMeBoard(res.me);
      setLastResult({ score: finalScore, isNewRecord: res.is_new_record });
    } catch {
      setLastResult({ score: finalScore, isNewRecord: false });
    }
  }, []);

  // Main arcade game loop
  useEffect(() => {
    if (mode !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const getW = () => canvas.clientWidth || 360;
    const getH = () => canvas.clientHeight || 640;

    const startTime = performance.now();
    let lastTime = startTime;
    let rafId = 0;
    let alive = true;
    let curScore = 0;
    let curHp = 2;
    const MAX_HP = 3;
    let shield = false;
    let invulnTimer = 0;
    let tripleTimer = 0;
    let shootTimer = 0;
    let asteroidTimer = 0.55;
    let waveTimer = 2.2;
    let nextBossScore = 260;
    let bossIndex = 0;
    let bossActive = false;
    let enemyIdSeq = 1;

    let activeCrate: RewardCrate | null = null;
    let crateRespawnCd = 0;

    const player = {
      x: getW() / 2,
      y: getH() - 95,
      targetX: getW() / 2,
      targetY: getH() - 95,
      r: 15,
    };

    const keys: Record<string, boolean> = {};
    let pointerActive = false;

    const stars: Star[] = Array.from({ length: 65 }, () => ({
      x: Math.random() * getW(),
      y: Math.random() * getH(),
      speed: 30 + Math.random() * 105,
      size: 1 + Math.random() * 2,
      alpha: 0.25 + Math.random() * 0.7,
    }));

    const bullets: Bullet[] = [];
    const enemies: Enemy[] = [];
    const particles: Particle[] = [];
    const powerUps: PowerUp[] = [];
    const floatingTexts: FloatingText[] = [];
    const shockwaves: Shockwave[] = [];

    const syncHud = () => {
      setScore(curScore);
      setHp(curHp);
      setHasShield(shield);
      setTripleLeft(Math.ceil(tripleTimer));
    };
    syncHud();

    const addFloatingText = (x: number, y: number, text: string, color: string) => {
      floatingTexts.push({ x, y, vy: -48, text, color, life: 1.15, maxLife: 1.15 });
    };

    const addShockwave = (x: number, y: number, color: string, maxR = 52) => {
      shockwaves.push({ x, y, r: 8, maxR, color, life: 0.42 });
    };

    const spawnExplosion = (x: number, y: number, color: string, count = 14, speedScale = 1) => {
      for (let i = 0; i < count; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (40 + Math.random() * 145) * speedScale;
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.35 + Math.random() * 0.4,
          maxLife: 0.75,
          color,
          size: 2 + Math.random() * 3,
        });
      }
    };

    const spawnAsteroid = (fromX?: number, fromY?: number) => {
      const w = getW();
      const big = Math.random() < 0.36;
      const r = big ? 20 + Math.random() * 8 : 11 + Math.random() * 7;
      const verts = Array.from({ length: 8 }, () => 0.74 + Math.random() * 0.34);
      enemies.push({
        id: enemyIdSeq++,
        kind: 'asteroid',
        x: fromX ?? r + Math.random() * Math.max(40, w - r * 2),
        y: fromY ?? -r - 10,
        vx: (Math.random() - 0.5) * 65,
        vy: 105 + Math.random() * 85 + Math.min(110, curScore * 0.06),
        r,
        hp: big ? 4 : 2,
        maxHp: big ? 4 : 2,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 3.8,
        phase: 0,
        baseX: 0,
        shootCd: 99,
        spawnCd: 99,
        points: big ? 12 : 5,
        verts,
      });
    };

    const spawnWedgeFormation = () => {
      const w = getW();
      const cx = Math.max(75, Math.min(w - 75, 75 + Math.random() * (w - 150)));
      const offsets = [
        { dx: 0, dy: 0 },
        { dx: -32, dy: -26 },
        { dx: 32, dy: -26 },
        { dx: -64, dy: -52 },
        { dx: 64, dy: -52 },
      ];
      for (const off of offsets) {
        enemies.push({
          id: enemyIdSeq++,
          kind: 'wedge',
          x: cx + off.dx,
          y: -24 + off.dy,
          vx: 0,
          vy: 122 + Math.min(75, curScore * 0.045),
          r: 13,
          hp: 2,
          maxHp: 2,
          rot: 0,
          rotSpeed: 0,
          phase: 0,
          baseX: cx + off.dx,
          shootCd: 0.7 + Math.random() * 1.1,
          spawnCd: 99,
          points: 12,
        });
      }
    };

    const spawnSineSquad = () => {
      const w = getW();
      const baseX = Math.max(70, Math.min(w - 70, w * (0.25 + Math.random() * 0.5)));
      for (let i = 0; i < 4; i += 1) {
        enemies.push({
          id: enemyIdSeq++,
          kind: 'sine',
          x: baseX,
          y: -25 - i * 40,
          vx: 0,
          vy: 112 + Math.min(65, curScore * 0.04),
          r: 12,
          hp: 2,
          maxHp: 2,
          rot: 0,
          rotSpeed: 0,
          phase: i * 0.75,
          baseX,
          shootCd: 0.9 + i * 0.28,
          spawnCd: 99,
          points: 15,
        });
      }
    };

    const spawnBoss = () => {
      const w = getW();
      bossActive = true;
      const variant = BOSS_ORDER[bossIndex % BOSS_ORDER.length];
      bossIndex += 1;
      const meta = BOSS_META[variant];
      const bossHp = 46 + Math.floor(curScore / 350) * 14;
      const speedX = variant === 'deadline' ? 115 : variant === 'scary_ai' ? 80 : 62;
      enemies.push({
        id: enemyIdSeq++,
        kind: 'boss',
        bossVariant: variant,
        x: w / 2,
        y: -70,
        vx: speedX,
        vy: 56,
        r: 42,
        hp: bossHp,
        maxHp: bossHp,
        rot: 0,
        rotSpeed: 1.0,
        phase: 0,
        baseX: w / 2,
        shootCd: 1.0,
        spawnCd: 2.8,
        points: 100,
      });
      setBossHud({ name: meta.name, pct: 100, color: meta.color });
      haptic('heavy');
    };

    const maybeDropPowerUp = (x: number, y: number, chance = 0.055, allowHeal = true) => {
      if (Math.random() > chance) return;
      const roll = Math.random();
      const kind: PowerUp['kind'] =
        roll < 0.58 ? 'triple' : roll < 0.9 || !allowHeal ? 'shield' : 'heal';
      powerUps.push({ x, y, vy: 95, kind });
    };

    const damagePlayer = () => {
      if (invulnTimer > 0 || rewardCruiseRef.current) return;
      if (shield) {
        shield = false;
        invulnTimer = 0.95;
        spawnExplosion(player.x, player.y, '#38BDF8', 20, 1.15);
        addShockwave(player.x, player.y, '#38BDF8', 58);
        addFloatingText(player.x, player.y - 22, 'ЩИТ ЗНЯТО!', '#38BDF8');
        haptic('medium');
        syncHud();
        return;
      }
      curHp -= 1;
      invulnTimer = 1.15;
      spawnExplosion(player.x, player.y, '#FF4F79', 22, 1.2);
      addShockwave(player.x, player.y, '#FF4F79', 50);
      haptic('heavy');
      syncHud();
      if (curHp <= 0) {
        alive = false;
        const durationSec = Math.max(1, (performance.now() - startTime) / 1000);
        finishRun(curScore, durationSec);
      }
    };

    const updatePointer = (clientX: number, clientY: number, isTouch: boolean) => {
      if (rewardCruiseRef.current) return;
      const rect = canvas.getBoundingClientRect();
      player.targetX = Math.max(20, Math.min(getW() - 20, clientX - rect.left));
      player.targetY = Math.max(50, Math.min(getH() - 24, clientY - rect.top - (isTouch ? 42 : 0)));
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e.clientX, e.clientY, e.pointerType === 'touch');
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!pointerActive && e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && e.buttons === 0 && !pointerActive) return;
      updatePointer(e.clientX, e.clientY, e.pointerType === 'touch');
    };
    const onPointerUp = () => {
      pointerActive = false;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      keys[e.key.toLowerCase()] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.key.toLowerCase()] = false;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    let hudTick = 0;

    const tick = (now: number) => {
      if (!alive) return;
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (pausedRef.current) return;

      const w = getW();
      const h = getH();
      const inCruise = rewardCruiseRef.current;

      // Stars ALWAYS move so space feels alive even during reward cruise!
      for (const s of stars) {
        s.y += s.speed * (inCruise ? 1.55 : 1) * dt;
        if (s.y > h) {
          s.y = -4;
          s.x = Math.random() * w;
        }
      }

      if (inCruise) {
        // Gentle autopilot cruise in bottom center while admiring the Star Path reward map
        player.targetX = w / 2 + Math.sin(now * 0.0022) * 28;
        player.targetY = h - 78 + Math.cos(now * 0.003) * 8;
        player.x += (player.targetX - player.x) * Math.min(1, dt * 6);
        player.y += (player.targetY - player.y) * Math.min(1, dt * 6);
      } else {
        // Normal combat controls & spawning
        const kbSpeed = 310;
        if (keys['arrowleft'] || keys['a']) player.targetX = Math.max(20, player.targetX - kbSpeed * dt);
        if (keys['arrowright'] || keys['d']) player.targetX = Math.min(w - 20, player.targetX + kbSpeed * dt);
        if (keys['arrowup'] || keys['w']) player.targetY = Math.max(50, player.targetY - kbSpeed * dt);
        if (keys['arrowdown'] || keys['s']) player.targetY = Math.min(h - 24, player.targetY + kbSpeed * dt);

        player.x += (player.targetX - player.x) * Math.min(1, dt * 16);
        player.y += (player.targetY - player.y) * Math.min(1, dt * 16);

        if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
        if (tripleTimer > 0) tripleTimer = Math.max(0, tripleTimer - dt);

        shootTimer -= dt;
        if (shootTimer <= 0) {
          shootTimer = tripleTimer > 0 ? 0.12 : 0.19;
          if (tripleTimer > 0) {
            bullets.push(
              { x: player.x, y: player.y - 20, vx: 0, vy: -560, color: '#FACC15', r: 4.2 },
              { x: player.x - 11, y: player.y - 12, vx: -105, vy: -530, color: '#FB923C', r: 3.6 },
              { x: player.x + 11, y: player.y - 12, vx: 105, vy: -530, color: '#FB923C', r: 3.6 }
            );
          } else {
            bullets.push(
              { x: player.x - 7, y: player.y - 14, vx: 0, vy: -510, color: '#FF4F79', r: 3 },
              { x: player.x + 7, y: player.y - 14, vx: 0, vy: -510, color: '#FF4F79', r: 3 }
            );
          }
        }

        // Dynamic next unclaimed reward tier (supports unlocking multiple tiers in ONE run!)
        const nextTierNum = rewardTierRef.current < 3 ? ((rewardTierRef.current + 1) as 1 | 2 | 3) : null;
        if (nextTierNum !== null && !activeCrate && curScore >= REWARD_THRESHOLDS[nextTierNum]) {
          if (crateRespawnCd > 0) {
            crateRespawnCd -= dt;
          } else {
            activeCrate = {
              tier: nextTierNum,
              x: w / 2,
              y: -36,
              vy: 56,
              phase: 0,
            };
            setCrateNotice(true);
            hapticSuccess();
          }
        }

        if (!bossActive && curScore >= nextBossScore) {
          spawnBoss();
          nextBossScore += 450;
        }

        asteroidTimer -= dt;
        if (asteroidTimer <= 0) {
          asteroidTimer = bossActive ? 1.35 : Math.max(0.32, 0.85 - curScore * 0.00035);
          spawnAsteroid();
        }

        if (!bossActive) {
          waveTimer -= dt;
          if (waveTimer <= 0) {
            waveTimer = Math.max(2.5, 4.3 - curScore * 0.0012);
            if (Math.random() < 0.52) spawnWedgeFormation();
            else spawnSineSquad();
          }
        }

        // Reward Crate Update & Pickup -> enters Cruise Mode instead of ending run!
        if (activeCrate) {
          activeCrate.phase += dt * 4;
          activeCrate.y += activeCrate.vy * dt;
          activeCrate.x = w / 2 + Math.sin(activeCrate.phase * 0.6) * 28;
          const dx = activeCrate.x - player.x;
          const dy = activeCrate.y - player.y;
          if (dx * dx + dy * dy < (30 + player.r) ** 2) {
            const pickedTier = activeCrate.tier;
            spawnExplosion(activeCrate.x, activeCrate.y, '#FACC15', 38, 1.5);
            addShockwave(activeCrate.x, activeCrate.y, '#FACC15', 100);
            // Dissolve all enemies & enemy bullets into peaceful stardust!
            for (const en of enemies) {
              spawnExplosion(en.x, en.y, '#C4B5FD', 10, 0.9);
            }
            enemies.length = 0;
            bullets.length = 0;
            bossActive = false;
            activeCrate = null;
            invulnTimer = 1.6;
            const durationSec = Math.max(1, (performance.now() - startTime) / 1000);
            claimCrateInFlight(curScore, durationSec, pickedTier);
          } else if (activeCrate.y > h + 45) {
            activeCrate = null;
            setCrateNotice(false);
            crateRespawnCd = 5.5;
          }
        }

        // Bullets
        for (let i = bullets.length - 1; i >= 0; i -= 1) {
          const b = bullets[i];
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.x < -20 || b.x > w + 20 || b.y < -30 || b.y > h + 30) {
            bullets.splice(i, 1);
            continue;
          }
          if (b.fromEnemy) {
            const dx = b.x - player.x;
            const dy = b.y - player.y;
            if (dx * dx + dy * dy < (b.r + player.r - 3) ** 2) {
              bullets.splice(i, 1);
              damagePlayer();
            }
          }
        }

        // Enemies
        for (let i = enemies.length - 1; i >= 0; i -= 1) {
          const e = enemies[i];
          e.phase += dt * 3.4;
          e.rot += e.rotSpeed * dt;

          if (e.kind === 'sine') {
            e.y += e.vy * dt;
            e.x = Math.max(18, Math.min(w - 18, e.baseX + Math.sin(e.phase) * 68));
            e.shootCd -= dt;
            if (e.shootCd <= 0 && e.y > 20 && e.y < h * 0.68) {
              e.shootCd = 1.6 + Math.random() * 1.0;
              bullets.push({
                x: e.x,
                y: e.y + e.r,
                vx: 0,
                vy: 255,
                fromEnemy: true,
                color: '#38BDF8',
                r: 3.5,
              });
            }
          } else if (e.kind === 'boss') {
            const variant = e.bossVariant ?? 'artblock';
            if (e.y < 92) {
              e.y += e.vy * dt;
            } else {
              e.x += e.vx * dt;
              if (e.x < 56 || e.x > w - 56) e.vx = -e.vx;
            }
            e.shootCd -= dt;
            if (e.shootCd <= 0) {
              if (variant === 'artblock') {
                // Heavy 8-way purple shock bolts
                e.shootCd = 1.25;
                for (let k = 0; k < 8; k += 1) {
                  const ang = e.phase * 0.4 + (k / 8) * Math.PI * 2;
                  bullets.push({
                    x: e.x,
                    y: e.y + 6,
                    vx: Math.cos(ang) * 165,
                    vy: Math.sin(ang) * 165,
                    fromEnemy: true,
                    color: '#C4B5FD',
                    r: 5,
                  });
                }
              } else if (variant === 'procrastination') {
                // Hypnotic rotating spiral stream
                e.shootCd = 0.28;
                const ang = e.phase * 1.4;
                for (let k = 0; k < 2; k += 1) {
                  const a = ang + k * Math.PI;
                  bullets.push({
                    x: e.x,
                    y: e.y + 4,
                    vx: Math.cos(a) * 170,
                    vy: Math.sin(a) * 170,
                    fromEnemy: true,
                    color: '#FACC15',
                    r: 4,
                  });
                }
              } else if (variant === 'scary_ai') {
                // Aimed cyber-fan laser burst toward player
                e.shootCd = 0.95;
                const aim = Math.atan2(player.y - e.y, player.x - e.x);
                for (const spread of [-0.35, -0.17, 0, 0.17, 0.35]) {
                  bullets.push({
                    x: e.x,
                    y: e.y + 12,
                    vx: Math.cos(aim + spread) * 235,
                    vy: Math.sin(aim + spread) * 235,
                    fromEnemy: true,
                    color: '#34D399',
                    r: 3.8,
                  });
                }
              } else {
                // Deadline: fast 12-way fire ring
                e.shootCd = 1.05;
                for (let k = 0; k < 12; k += 1) {
                  const ang = e.phase * 0.65 + (k / 12) * Math.PI * 2;
                  bullets.push({
                    x: e.x,
                    y: e.y + 8,
                    vx: Math.cos(ang) * 195,
                    vy: Math.sin(ang) * 195,
                    fromEnemy: true,
                    color: '#F87171',
                    r: 4,
                  });
                }
              }
            }
            e.spawnCd -= dt;
            if (e.spawnCd <= 0) {
              e.spawnCd = variant === 'scary_ai' ? 2.2 : 2.9;
              if (variant === 'artblock') {
                spawnAsteroid(e.x - 28, e.y + 20);
                spawnAsteroid(e.x + 28, e.y + 20);
              } else {
                for (const side of [-1, 1]) {
                  enemies.push({
                    id: enemyIdSeq++,
                    kind: 'mini',
                    x: e.x + side * 34,
                    y: e.y + 18,
                    vx: side * 62,
                    vy: 175,
                    r: 10,
                    hp: 1,
                    maxHp: 1,
                    rot: 0,
                    rotSpeed: 0,
                    phase: 0,
                    baseX: e.x + side * 34,
                    shootCd: 99,
                    spawnCd: 99,
                    points: 8,
                  });
                }
              }
            }
          } else {
            e.x += e.vx * dt;
            e.y += e.vy * dt;
            if (e.kind === 'wedge') {
              e.shootCd -= dt;
              if (e.shootCd <= 0 && e.y > 20 && e.y < h * 0.68) {
                e.shootCd = 1.6 + Math.random() * 1.0;
                bullets.push({
                  x: e.x,
                  y: e.y + e.r,
                  vx: 0,
                  vy: 255,
                  fromEnemy: true,
                  color: '#FF4F79',
                  r: 3.5,
                });
              }
            }
          }

          if (e.y > h + 60) {
            if (e.kind === 'boss') {
              bossActive = false;
              setBossHud(null);
            }
            enemies.splice(i, 1);
            continue;
          }

          let destroyed = false;
          for (let j = bullets.length - 1; j >= 0; j -= 1) {
            const b = bullets[j];
            if (b.fromEnemy) continue;
            const dx = b.x - e.x;
            const dy = b.y - e.y;
            if (dx * dx + dy * dy < (b.r + e.r) ** 2) {
              bullets.splice(j, 1);
              e.hp -= 1;
              spawnExplosion(b.x, b.y, '#FACC15', 4, 0.45);
              if (e.kind === 'boss') {
                const meta = BOSS_META[e.bossVariant ?? 'artblock'];
                setBossHud({
                  name: meta.name,
                  pct: Math.max(0, Math.round((e.hp / e.maxHp) * 100)),
                  color: meta.color,
                });
              }
              if (e.hp <= 0) {
                curScore += e.points;
                if (e.kind === 'boss') {
                  const meta = BOSS_META[e.bossVariant ?? 'artblock'];
                  bossActive = false;
                  setBossHud(null);
                  spawnExplosion(e.x, e.y, meta.color, 44, 1.7);
                  spawnExplosion(e.x, e.y, '#FACC15', 26, 1.3);
                  addShockwave(e.x, e.y, meta.accent, 95);
                  addFloatingText(e.x, e.y, `+100 ${meta.name.toUpperCase()}!`, '#FACC15');
                  maybeDropPowerUp(e.x, e.y, 0.55, false);
                  hapticSuccess();
                } else {
                  spawnExplosion(e.x, e.y, e.kind === 'asteroid' ? '#A78BFA' : '#FF6B4A', 12, 0.9);
                  maybeDropPowerUp(e.x, e.y, 0.055, true);
                }
                enemies.splice(i, 1);
                destroyed = true;
                break;
              }
            }
          }
          if (destroyed) continue;

          const pdx = e.x - player.x;
          const pdy = e.y - player.y;
          if (pdx * pdx + pdy * pdy < (e.r + player.r - 4) ** 2) {
            if (e.kind !== 'boss') enemies.splice(i, 1);
            damagePlayer();
          }
        }

        // PowerUps
        for (let i = powerUps.length - 1; i >= 0; i -= 1) {
          const p = powerUps[i];
          p.y += p.vy * dt;
          if (p.y > h + 20) {
            powerUps.splice(i, 1);
            continue;
          }
          const dx = p.x - player.x;
          const dy = p.y - player.y;
          if (dx * dx + dy * dy < (18 + player.r) ** 2) {
            if (p.kind === 'triple') {
              tripleTimer = 9;
              addShockwave(player.x, player.y, '#FACC15', 60);
              addFloatingText(player.x, player.y - 24, '⚡ ПОТРІЙНИЙ ЛАЗЕР!', '#FACC15');
            } else if (p.kind === 'shield') {
              shield = true;
              addShockwave(player.x, player.y, '#38BDF8', 60);
              addFloatingText(player.x, player.y - 24, '🛡️ ЕНЕРГОЩИТ!', '#38BDF8');
            } else if (p.kind === 'heal') {
              curHp = Math.min(MAX_HP, curHp + 1);
              addShockwave(player.x, player.y, '#34D399', 60);
              addFloatingText(player.x, player.y - 24, '❤️ +1 ЖИТТЯ!', '#34D399');
            }
            spawnExplosion(p.x, p.y, '#34D399', 14, 0.85);
            haptic('medium');
            powerUps.splice(i, 1);
            syncHud();
          }
        }
      }

      // Particles, shockwaves, floating texts animate in both combat & cruise
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      for (let i = shockwaves.length - 1; i >= 0; i -= 1) {
        const sw = shockwaves[i];
        sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 11);
        sw.life -= dt;
        if (sw.life <= 0) shockwaves.splice(i, 1);
      }
      for (let i = floatingTexts.length - 1; i >= 0; i -= 1) {
        const ft = floatingTexts[i];
        ft.y += ft.vy * dt;
        ft.life -= dt;
        if (ft.life <= 0) floatingTexts.splice(i, 1);
      }

      hudTick += dt;
      if (hudTick >= 0.12) {
        hudTick = 0;
        syncHud();
      }

      // --- RENDER ---
      ctx.fillStyle = '#191426';
      ctx.fillRect(0, 0, w, h);

      for (const s of stars) {
        ctx.fillStyle = `rgba(255,255,255,${s.alpha})`;
        ctx.fillRect(s.x, s.y, s.size, s.size);
      }

      for (const sw of shockwaves) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, sw.life / 0.42);
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }

      for (const p of powerUps) {
        ctx.save();
        ctx.translate(p.x, p.y);
        const col = p.kind === 'triple' ? '#FACC15' : p.kind === 'shield' ? '#38BDF8' : '#34D399';
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(25,20,38,0.85)';
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.kind === 'triple' ? '⚡' : p.kind === 'shield' ? '🛡️' : '❤️', 0, 1);
        ctx.restore();
      }

      // Golden Reward Crate
      if (activeCrate) {
        ctx.save();
        ctx.translate(activeCrate.x, activeCrate.y);
        const pulse = 1 + Math.sin(activeCrate.phase * 2) * 0.1;
        ctx.save();
        ctx.rotate(activeCrate.phase * 0.6);
        for (let rIdx = 0; rIdx < 8; rIdx += 1) {
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(-6, -46);
          ctx.lineTo(6, -46);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
        ctx.beginPath();
        ctx.arc(0, 0, 30 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
        ctx.fill();
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#F59E0B';
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(-20, -16, 40, 32, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#7C2D12';
        ctx.fillRect(-20, -3, 40, 5);
        ctx.fillStyle = '#FEF08A';
        ctx.fillRect(-5, -6, 10, 11);
        ctx.font = 'bold 11px sans-serif';
        ctx.fillStyle = '#FEF08A';
        ctx.textAlign = 'center';
        ctx.fillText('🎁 КЕЙС!', 0, -25);
        ctx.restore();
      }

      for (const b of bullets) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = b.color;
        ctx.fill();
      }

      // Enemies (with 4 visually distinct boss silhouettes!)
      for (const e of enemies) {
        ctx.save();
        ctx.translate(e.x, e.y);
        if (e.kind === 'asteroid' && e.verts) {
          ctx.rotate(e.rot);
          ctx.beginPath();
          e.verts.forEach((v, idx) => {
            const ang = (idx / e.verts!.length) * Math.PI * 2;
            const px = Math.cos(ang) * e.r * v;
            const py = Math.sin(ang) * e.r * v;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fillStyle = '#3B3054';
          ctx.fill();
          ctx.strokeStyle = '#9D85D6';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else if (e.kind === 'boss') {
          const variant = e.bossVariant ?? 'artblock';
          if (variant === 'artblock') {
            // Purple hexagonal crystal monolith
            ctx.beginPath();
            for (let k = 0; k < 6; k += 1) {
              const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
              const px = Math.cos(a) * e.r;
              const py = Math.sin(a) * e.r * 0.85;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fillStyle = '#3B1E66';
            ctx.fill();
            ctx.strokeStyle = '#C4B5FD';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.strokeStyle = '#8B5CF6';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-18, -14);
            ctx.lineTo(0, 4);
            ctx.lineTo(16, -12);
            ctx.moveTo(0, 4);
            ctx.lineTo(0, 24);
            ctx.stroke();
          } else if (variant === 'procrastination') {
            // Golden hypnotic ringed saucer
            ctx.beginPath();
            ctx.ellipse(0, 0, e.r * 1.15, e.r * 0.62, 0, 0, Math.PI * 2);
            ctx.fillStyle = '#45260E';
            ctx.fill();
            ctx.strokeStyle = '#F59E0B';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.rotate(e.phase * 0.8);
            ctx.beginPath();
            ctx.arc(0, 0, 20, 0, Math.PI * 1.4);
            ctx.strokeStyle = '#FEF08A';
            ctx.lineWidth = 3;
            ctx.stroke();
          } else if (variant === 'scary_ai') {
            // Cyber diamond matrix with glowing red AI eye
            ctx.beginPath();
            ctx.moveTo(0, -e.r);
            ctx.lineTo(e.r * 1.05, 0);
            ctx.lineTo(0, e.r);
            ctx.lineTo(-e.r * 1.05, 0);
            ctx.closePath();
            ctx.fillStyle = '#0D332B';
            ctx.fill();
            ctx.strokeStyle = '#34D399';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(Math.sin(e.phase) * 8, 0, 11, 0, Math.PI * 2);
            ctx.fillStyle = '#EF4444';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(Math.sin(e.phase) * 8, 0, 4, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
          } else {
            // Deadline: fiery spiked dreadnought
            ctx.beginPath();
            ctx.moveTo(0, e.r * 1.05);
            ctx.lineTo(-e.r * 1.15, 2);
            ctx.lineTo(-e.r * 0.75, -e.r * 0.75);
            ctx.lineTo(0, -e.r * 0.9);
            ctx.lineTo(e.r * 0.75, -e.r * 0.75);
            ctx.lineTo(e.r * 1.15, 2);
            ctx.closePath();
            ctx.fillStyle = '#52141E';
            ctx.fill();
            ctx.strokeStyle = '#EF4444';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, 0, 13 + Math.sin(e.phase * 2.5) * 3, 0, Math.PI * 2);
            ctx.fillStyle = '#FACC15';
            ctx.fill();
          }
        } else {
          ctx.beginPath();
          ctx.moveTo(0, e.r);
          ctx.lineTo(-e.r, -e.r * 0.7);
          ctx.lineTo(0, -e.r * 0.3);
          ctx.lineTo(e.r, -e.r * 0.7);
          ctx.closePath();
          ctx.fillStyle = e.kind === 'sine' ? '#38BDF8' : e.kind === 'mini' ? '#FACC15' : '#FF4F79';
          ctx.fill();
        }
        ctx.restore();
      }

      // Player Ship
      if (invulnTimer <= 0 || inCruise || Math.floor(invulnTimer * 14) % 2 === 0) {
        ctx.save();
        ctx.translate(player.x, player.y);
        if (tripleTimer > 0 && !inCruise) {
          ctx.beginPath();
          ctx.arc(0, 0, 24, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.14)';
          ctx.fill();
        }
        ctx.beginPath();
        ctx.moveTo(-5, 14);
        ctx.lineTo(0, 22 + Math.random() * 8);
        ctx.lineTo(5, 14);
        ctx.closePath();
        ctx.fillStyle = tripleTimer > 0 ? '#FEF08A' : '#FACC15';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, -18);
        ctx.lineTo(-16, 14);
        ctx.lineTo(-5, 10);
        ctx.lineTo(0, 15);
        ctx.lineTo(5, 10);
        ctx.lineTo(16, 14);
        ctx.closePath();
        ctx.fillStyle = '#FF4F79';
        ctx.fill();
        ctx.strokeStyle = tripleTimer > 0 ? '#FACC15' : '#FFD1DC';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, -2, 3.5, 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#7DD3FC';
        ctx.fill();
        if (shield) {
          ctx.beginPath();
          ctx.arc(0, 0, 24, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
          ctx.lineWidth = 2.6;
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const pt of particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      for (const ft of floatingTexts) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
        ctx.font = '800 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [claimCrateInFlight, finishRun, mode]);

  const startNewGame = () => {
    haptic('medium');
    setPaused(false);
    setScore(0);
    setHp(2);
    setHasShield(false);
    setTripleLeft(0);
    setBossHud(null);
    setCrateNotice(false);
    setActiveRewardPopup(null);
    setLastResult(null);
    setMode('playing');
  };

  const rankColor = (rank: number) => {
    if (rank === 1) return 'text-[#FACC15]';
    if (rank === 2) return 'text-[#38BDF8]';
    if (rank === 3) return 'text-[#FB923C]';
    return 'text-[#FF6B8B]';
  };

  const curRewardTier = meBoard?.reward_tier ?? 0;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      className="absolute inset-0 z-[80] bg-[#1F1A2B] text-[#FBF7F2] flex flex-col overflow-hidden select-none"
    >
      {mode === 'playing' ? (
        <div className="relative flex-1 flex flex-col overflow-hidden">
          {/* In-game HUD */}
          <div className="absolute top-2 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
            <div className="flex items-center gap-2 bg-[#1F1A2B]/95 px-2.5 py-1 rounded-xl border border-[#FF4F79]/35">
              <span className="text-xs font-black text-[#FACC15]">{score}</span>
              <span className="text-xs">{'❤️'.repeat(Math.max(0, hp))}</span>
              {hasShield && <span className="text-xs">🛡️</span>}
              {tripleLeft > 0 && <span className="text-[10px] font-extrabold text-[#FACC15]">⚡{tripleLeft}s</span>}
            </div>
            <div className="flex items-center gap-1.5 pointer-events-auto">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="w-8 h-8 rounded-xl bg-[#2E2442]/90 border border-white/15 text-white flex items-center justify-center cursor-pointer"
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  setActiveRewardPopup(null);
                  setMode('menu');
                  loadLeaderboard();
                }}
                className="w-8 h-8 rounded-xl bg-[#2E2442]/90 border border-white/15 text-[#FF6B8B] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {crateNotice && !activeRewardPopup && (
            <div className="absolute top-11 left-1/2 -translate-x-1/2 z-10 pointer-events-none px-3 py-1 rounded-full bg-amber-400/20 border border-amber-300/60 text-[#FEF08A] text-[11px] font-black animate-bounce whitespace-nowrap">
              🎁 Злови золотий кейс!
            </div>
          )}

          {bossHud && !activeRewardPopup && (
            <div className="absolute top-12 left-4 right-4 z-10 pointer-events-none space-y-0.5">
              <div className="text-[10px] font-black uppercase tracking-wider text-center" style={{ color: bossHud.color }}>
                ⚠️ Бос: {bossHud.name}
              </div>
              <div className="h-2 rounded-full bg-[#2E2442] border border-white/20 overflow-hidden">
                <div
                  className="h-full transition-all duration-100"
                  style={{ width: `${bossHud.pct}%`, backgroundColor: bossHud.color }}
                />
              </div>
            </div>
          )}

          <div className="flex-1 w-full h-full touch-none">
            <canvas ref={canvasRef} className="block w-full h-full touch-none" />
          </div>

          {/* In-Flight Reward Overlay (Ship cruises peacefully below!) */}
          <AnimatePresence>
            {activeRewardPopup && (
              <motion.div
                initial={{ opacity: 0, y: -16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -16 }}
                className="absolute inset-x-4 top-16 z-30 rounded-3xl bg-[#1F1A2B]/95 border border-[#FF4F79]/45 p-5 shadow-2xl text-center space-y-3"
              >
                <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#FACC15]">
                  Шлях до зірок · Кейс {activeRewardPopup}/3
                </div>
                <div className="text-base font-black text-white">
                  {REWARD_TITLES[activeRewardPopup]}
                </div>

                <StarPathMiniMap tier={Math.max(curRewardTier, activeRewardPopup)} activeTier={activeRewardPopup} />

                <p className="text-xs font-bold text-[#FF859D]">
                  {activeRewardPopup >= 3 ? 'Всі нагороди розблоковано!' : 'Нагороду отримано, продовжуй шлях'}
                </p>

                <button
                  type="button"
                  onClick={() => {
                    haptic('light');
                    setActiveRewardPopup(null);
                  }}
                  className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#FF4F79] to-[#FF6B4A] text-white font-black text-sm shadow-lg active:scale-95 transition cursor-pointer"
                >
                  Летіти далі 🚀
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {paused && !activeRewardPopup && (
            <div className="absolute inset-0 z-20 bg-[#191426]/92 flex flex-col items-center justify-center gap-3 p-6">
              <div className="text-xl font-black text-[#FF4F79]">Пауза</div>
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="w-48 py-2.5 rounded-2xl bg-[#FF4F79] text-white font-extrabold text-sm cursor-pointer"
              >
                Продовжити
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaused(false);
                  setMode('menu');
                  loadLeaderboard();
                }}
                className="w-48 py-2.5 rounded-2xl bg-[#2E2442] text-[#FF6B8B] font-extrabold text-sm cursor-pointer"
              >
                В меню
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col items-center">
          {/* Logo & Tagline */}
          <img
            src="/astroart/astroart_logo.svg"
            alt="Астроарт"
            className="w-40 h-auto object-contain drop-shadow-[0_0_20px_rgba(255,79,121,0.35)]"
            loading="lazy" decoding="async"
          />
          <p className="text-[11px] font-bold text-[#FF5C77] mt-1 text-center">
            Досліджуй, перемагай, отримуй винагороду
          </p>

          {/* Star Path Mini-Map right in Menu */}
          <div className="w-full max-w-xs mt-2 px-2 py-2 rounded-2xl bg-[#261E38]/75 border border-white/10">
            <StarPathMiniMap tier={curRewardTier} />
            <div className="text-[10px] font-bold text-center text-white/70 -mt-1">
              {curRewardTier >= 3
                ? 'Всі нагороди розблоковано ✨'
                : curRewardTier > 0
                ? 'Нагороду отримано, продовжуй шлях'
                : 'Шукай шлях до зірок...'}
            </div>
          </div>

          {/* Game Over Result Banner */}
          {mode === 'gameover' && lastResult && (
            <div className="w-full max-w-xs mt-3 p-3 rounded-2xl bg-[#2B2042] border border-[#FF4F79]/45 text-center space-y-1">
              <div className="text-xs font-extrabold text-[#FF6B8B] uppercase">Гра завершена</div>
              <div className="text-2xl font-black text-[#FACC15]">{lastResult.score} очок</div>
              {lastResult.isNewRecord && (
                <div className="text-xs font-extrabold text-emerald-300">✨ Новий особистий рекорд!</div>
              )}
            </div>
          )}

          {/* Retro Arcade Leaderboard Table (1..10 + Ви.) */}
          <div className="w-full max-w-xs mt-3.5">
            <div className="text-xs font-extrabold text-[#FF5C77] mb-1">лідери:</div>
            <div className="text-xs font-bold border-t border-[#FF4F79]/60">
              {Array.from({ length: 10 }, (_, idx) => {
                const row = leaders[idx];
                const rank = idx + 1;
                return (
                  <div
                    key={rank}
                    className="grid grid-cols-[34px_1fr_68px] border-b border-[#FF4F79]/50 py-1 items-center"
                  >
                    <span className="text-[#FF5C77] pr-1.5 border-r border-[#FF4F79]/50">{rank}.</span>
                    <span className={`px-2 truncate border-r border-[#FF4F79]/50 ${row ? rankColor(rank) : 'text-white/20'}`}>
                      {loadingBoard && rank === 1 ? 'Завантаження...' : row ? row.display_name : ''}
                    </span>
                    <span className={`pl-2 text-right font-extrabold ${row ? rankColor(rank) : 'text-white/20'}`}>
                      {row ? row.score : ''}
                    </span>
                  </div>
                );
              })}
              <div className="grid grid-cols-[34px_1fr_68px] border-b border-[#FF4F79]/70 py-1.5 items-center bg-[#FF4F79]/10">
                <span className="text-[#FF5C77] font-extrabold pr-1.5 border-r border-[#FF4F79]/50">Ви.</span>
                <span className="px-2 truncate border-r border-[#FF4F79]/50 text-[#FF859D] font-extrabold">
                  {meBoard?.display_name ?? 'Пілот'}
                </span>
                <span className="pl-2 text-right font-extrabold text-[#FF859D]">
                  {meBoard?.score ?? 0}
                </span>
              </div>
            </div>
          </div>

          {/* Menu Buttons */}
          <div className="w-full max-w-xs mt-4 space-y-2.5">
            <button
              type="button"
              onClick={startNewGame}
              className="w-full py-3 rounded-2xl bg-[#2E2442] hover:bg-[#3A2D54] border border-[#FF4F79]/35 text-[#FF5C77] font-extrabold text-sm flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
            >
              {mode === 'gameover' && <RotateCcw className="w-4 h-4" />}
              <span>{mode === 'gameover' ? 'Грати ще' : 'Нова гра'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 rounded-2xl bg-[#2E2442] hover:bg-[#3A2D54] border border-white/10 text-[#FF5C77] font-extrabold text-sm transition active:scale-95 cursor-pointer"
            >
              Вихід
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
