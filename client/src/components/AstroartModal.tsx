import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Pause, Play, RotateCcw, Trophy, X } from 'lucide-react';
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
}

interface Props {
  onClose: () => void;
}

type ScreenMode = 'menu' | 'playing' | 'gameover';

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

const TARGET_ACHIEVEMENT_SCORE = 500;

export function AstroartModal({ onClose }: Props) {
  const [mode, setMode] = useState<ScreenMode>('menu');
  const [paused, setPaused] = useState(false);
  const [leaders, setLeaders] = useState<LeaderRow[]>([]);
  const [meBoard, setMeBoard] = useState<MeBoard | null>(null);
  const [loadingBoard, setLoadingBoard] = useState(true);

  // HUD state
  const [score, setScore] = useState(0);
  const [hp, setHp] = useState(3);
  const [hasShield, setHasShield] = useState(false);
  const [tripleLeft, setTripleLeft] = useState(0);
  const [bossHpPct, setBossHpPct] = useState<number | null>(null);
  const [lastResult, setLastResult] = useState<{
    score: number;
    isNewRecord: boolean;
    unlockedNow: boolean;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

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

  const finishRun = useCallback(async (finalScore: number, durationSec: number) => {
    setMode('gameover');
    setBossHpPct(null);
    haptic('heavy');
    try {
      const res = await api.submitAstroartScore(finalScore, durationSec);
      setLeaders(res.leaders);
      setMeBoard(res.me);
      setLastResult({
        score: finalScore,
        isNewRecord: res.is_new_record,
        unlockedNow: res.achievement_unlocked_now,
      });
      if (res.achievement_unlocked_now) {
        hapticSuccess();
        window.dispatchEvent(
          new CustomEvent('moki:achievement-unlocked', {
            detail: { text: '🚀 Секретну ачівку "Астроарт" відкрито!' },
          })
        );
      }
    } catch {
      setLastResult({ score: finalScore, isNewRecord: false, unlockedNow: false });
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

    // Game state
    const startTime = performance.now();
    let lastTime = startTime;
    let rafId = 0;
    let alive = true;
    let curScore = 0;
    let curHp = 3;
    let shield = false;
    let invulnTimer = 0;
    let tripleTimer = 0;
    let shootTimer = 0;
    let asteroidTimer = 0.7;
    let waveTimer = 2.8;
    let nextBossScore = 350;
    let bossActive = false;
    let enemyIdSeq = 1;

    const player = {
      x: getW() / 2,
      y: getH() - 95,
      targetX: getW() / 2,
      targetY: getH() - 95,
      r: 16,
    };

    const keys: Record<string, boolean> = {};
    let pointerActive = false;

    const stars: Star[] = Array.from({ length: 65 }, () => ({
      x: Math.random() * getW(),
      y: Math.random() * getH(),
      speed: 25 + Math.random() * 95,
      size: 1 + Math.random() * 2,
      alpha: 0.25 + Math.random() * 0.7,
    }));

    const bullets: Bullet[] = [];
    const enemies: Enemy[] = [];
    const particles: Particle[] = [];
    const powerUps: PowerUp[] = [];

    const syncHud = () => {
      setScore(curScore);
      setHp(curHp);
      setHasShield(shield);
      setTripleLeft(Math.ceil(tripleTimer));
    };
    syncHud();

    const spawnExplosion = (x: number, y: number, color: string, count = 14, speedScale = 1) => {
      for (let i = 0; i < count; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (40 + Math.random() * 140) * speedScale;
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

    const spawnAsteroid = () => {
      const w = getW();
      const big = Math.random() < 0.32;
      const r = big ? 20 + Math.random() * 8 : 11 + Math.random() * 7;
      const verts = Array.from({ length: 8 }, () => 0.74 + Math.random() * 0.34);
      enemies.push({
        id: enemyIdSeq++,
        kind: 'asteroid',
        x: r + Math.random() * Math.max(40, w - r * 2),
        y: -r - 10,
        vx: (Math.random() - 0.5) * 45,
        vy: 85 + Math.random() * 75 + Math.min(80, curScore * 0.08),
        r,
        hp: big ? 3 : 1,
        maxHp: big ? 3 : 1,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 3.5,
        phase: 0,
        baseX: 0,
        shootCd: 99,
        spawnCd: 99,
        points: big ? 25 : 10,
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
          vy: 105 + Math.min(60, curScore * 0.05),
          r: 13,
          hp: 2,
          maxHp: 2,
          rot: 0,
          rotSpeed: 0,
          phase: 0,
          baseX: cx + off.dx,
          shootCd: 0.9 + Math.random() * 1.4,
          spawnCd: 99,
          points: 20,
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
          y: -25 - i * 42,
          vx: 0,
          vy: 95 + Math.min(50, curScore * 0.04),
          r: 12,
          hp: 2,
          maxHp: 2,
          rot: 0,
          rotSpeed: 0,
          phase: i * 0.75,
          baseX,
          shootCd: 1.1 + i * 0.35,
          spawnCd: 99,
          points: 25,
        });
      }
    };

    const spawnBoss = () => {
      const w = getW();
      bossActive = true;
      const bossHp = 38 + Math.floor(curScore / 200) * 10;
      enemies.push({
        id: enemyIdSeq++,
        kind: 'boss',
        x: w / 2,
        y: -70,
        vx: 55,
        vy: 50,
        r: 42,
        hp: bossHp,
        maxHp: bossHp,
        rot: 0,
        rotSpeed: 0.9,
        phase: 0,
        baseX: w / 2,
        shootCd: 1.2,
        spawnCd: 3.4,
        points: 200,
      });
      setBossHpPct(100);
      haptic('heavy');
    };

    const maybeDropPowerUp = (x: number, y: number, chance = 0.14) => {
      if (Math.random() > chance) return;
      const roll = Math.random();
      const kind: PowerUp['kind'] = roll < 0.5 ? 'triple' : roll < 0.8 ? 'shield' : 'heal';
      powerUps.push({ x, y, vy: 85, kind });
    };

    const damagePlayer = () => {
      if (invulnTimer > 0) return;
      if (shield) {
        shield = false;
        invulnTimer = 1.0;
        spawnExplosion(player.x, player.y, '#38BDF8', 18, 1.1);
        haptic('medium');
        syncHud();
        return;
      }
      curHp -= 1;
      invulnTimer = 1.3;
      spawnExplosion(player.x, player.y, '#FF4F79', 22, 1.2);
      haptic('heavy');
      syncHud();
      if (curHp <= 0) {
        alive = false;
        const durationSec = Math.max(1, (performance.now() - startTime) / 1000);
        finishRun(curScore, durationSec);
      }
    };

    // Pointer / Touch / Keyboard input
    const updatePointer = (clientX: number, clientY: number, isTouch: boolean) => {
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

      // Keyboard movement
      const kbSpeed = 300;
      if (keys['arrowleft'] || keys['a']) player.targetX = Math.max(20, player.targetX - kbSpeed * dt);
      if (keys['arrowright'] || keys['d']) player.targetX = Math.min(w - 20, player.targetX + kbSpeed * dt);
      if (keys['arrowup'] || keys['w']) player.targetY = Math.max(50, player.targetY - kbSpeed * dt);
      if (keys['arrowdown'] || keys['s']) player.targetY = Math.min(h - 24, player.targetY + kbSpeed * dt);

      // Smooth player tracking
      player.x += (player.targetX - player.x) * Math.min(1, dt * 16);
      player.y += (player.targetY - player.y) * Math.min(1, dt * 16);

      if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
      if (tripleTimer > 0) tripleTimer = Math.max(0, tripleTimer - dt);

      // Auto-fire
      shootTimer -= dt;
      if (shootTimer <= 0) {
        shootTimer = tripleTimer > 0 ? 0.14 : 0.17;
        if (tripleTimer > 0) {
          bullets.push(
            { x: player.x, y: player.y - 18, vx: 0, vy: -520, color: '#FACC15', r: 3.5 },
            { x: player.x - 10, y: player.y - 12, vx: -85, vy: -500, color: '#FF6B4A', r: 3 },
            { x: player.x + 10, y: player.y - 12, vx: 85, vy: -500, color: '#FF6B4A', r: 3 }
          );
        } else {
          bullets.push(
            { x: player.x - 7, y: player.y - 14, vx: 0, vy: -510, color: '#FF4F79', r: 3 },
            { x: player.x + 7, y: player.y - 14, vx: 0, vy: -510, color: '#FF4F79', r: 3 }
          );
        }
      }

      // Spawning
      if (!bossActive && curScore >= nextBossScore) {
        spawnBoss();
        nextBossScore += 650;
      }

      asteroidTimer -= dt;
      if (asteroidTimer <= 0) {
        asteroidTimer = bossActive ? 1.5 : Math.max(0.42, 1.05 - curScore * 0.0005);
        spawnAsteroid();
      }

      if (!bossActive) {
        waveTimer -= dt;
        if (waveTimer <= 0) {
          waveTimer = Math.max(3.2, 5.2 - curScore * 0.0015);
          if (Math.random() < 0.52) spawnWedgeFormation();
          else spawnSineSquad();
        }
      }

      // Stars
      for (const s of stars) {
        s.y += s.speed * dt;
        if (s.y > h) {
          s.y = -4;
          s.x = Math.random() * w;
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
        e.phase += dt * 3.2;
        e.rot += e.rotSpeed * dt;

        if (e.kind === 'sine') {
          e.y += e.vy * dt;
          e.x = Math.max(18, Math.min(w - 18, e.baseX + Math.sin(e.phase) * 65));
          e.shootCd -= dt;
          if (e.shootCd <= 0 && e.y > 20 && e.y < h * 0.65) {
            e.shootCd = 2.0 + Math.random() * 1.2;
            bullets.push({
              x: e.x,
              y: e.y + e.r,
              vx: 0,
              vy: 230,
              fromEnemy: true,
              color: '#38BDF8',
              r: 3.5,
            });
          }
        } else if (e.kind === 'boss') {
          if (e.y < 92) {
            e.y += e.vy * dt;
          } else {
            e.x += e.vx * dt;
            if (e.x < 56 || e.x > w - 56) e.vx = -e.vx;
          }
          // Radial omni-directional bullet ring!
          e.shootCd -= dt;
          if (e.shootCd <= 0) {
            e.shootCd = 1.35;
            const spokes = 10;
            const baseAng = e.phase * 0.5;
            for (let k = 0; k < spokes; k += 1) {
              const ang = baseAng + (k / spokes) * Math.PI * 2;
              bullets.push({
                x: e.x,
                y: e.y + 8,
                vx: Math.cos(ang) * 165,
                vy: Math.sin(ang) * 165,
                fromEnemy: true,
                color: '#FACC15',
                r: 4,
              });
            }
          }
          // Launch mini interceptors!
          e.spawnCd -= dt;
          if (e.spawnCd <= 0) {
            e.spawnCd = 3.2;
            for (const side of [-1, 1]) {
              enemies.push({
                id: enemyIdSeq++,
                kind: 'mini',
                x: e.x + side * 34,
                y: e.y + 18,
                vx: side * 55,
                vy: 155,
                r: 10,
                hp: 1,
                maxHp: 1,
                rot: 0,
                rotSpeed: 0,
                phase: 0,
                baseX: e.x + side * 34,
                shootCd: 99,
                spawnCd: 99,
                points: 15,
              });
            }
          }
        } else {
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          if (e.kind === 'wedge') {
            e.shootCd -= dt;
            if (e.shootCd <= 0 && e.y > 20 && e.y < h * 0.65) {
              e.shootCd = 2.0 + Math.random() * 1.2;
              bullets.push({
                x: e.x,
                y: e.y + e.r,
                vx: 0,
                vy: 230,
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
            setBossHpPct(null);
          }
          enemies.splice(i, 1);
          continue;
        }

        // Player bullet collisions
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
              setBossHpPct(Math.max(0, Math.round((e.hp / e.maxHp) * 100)));
            }
            if (e.hp <= 0) {
              curScore += e.points;
              if (e.kind === 'boss') {
                bossActive = false;
                setBossHpPct(null);
                curHp = Math.min(4, curHp + 1);
                spawnExplosion(e.x, e.y, '#FF4F79', 40, 1.7);
                spawnExplosion(e.x, e.y, '#FACC15', 25, 1.3);
                maybeDropPowerUp(e.x, e.y, 1);
                hapticSuccess();
              } else {
                spawnExplosion(e.x, e.y, e.kind === 'asteroid' ? '#A78BFA' : '#FF6B4A', 12, 0.9);
                maybeDropPowerUp(e.x, e.y, 0.12);
              }
              enemies.splice(i, 1);
              destroyed = true;
              break;
            }
          }
        }
        if (destroyed) continue;

        // Player collision
        const pdx = e.x - player.x;
        const pdy = e.y - player.y;
        if (pdx * pdx + pdy * pdy < (e.r + player.r - 4) ** 2) {
          if (e.kind !== 'boss') {
            enemies.splice(i, 1);
          }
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
        if (dx * dx + dy * dy < (16 + player.r) ** 2) {
          if (p.kind === 'triple') tripleTimer = 8;
          else if (p.kind === 'shield') shield = true;
          else if (p.kind === 'heal') curHp = Math.min(4, curHp + 1);
          spawnExplosion(p.x, p.y, '#34D399', 10, 0.7);
          haptic('light');
          powerUps.splice(i, 1);
          syncHud();
        }
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }

      // Throttled HUD sync
      hudTick += dt;
      if (hudTick >= 0.12) {
        hudTick = 0;
        syncHud();
      }

      // --- RENDER ---
      ctx.fillStyle = '#191426';
      ctx.fillRect(0, 0, w, h);

      // Stars
      for (const s of stars) {
        ctx.fillStyle = `rgba(255,255,255,${s.alpha})`;
        ctx.fillRect(s.x, s.y, s.size, s.size);
      }

      // PowerUps
      for (const p of powerUps) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fillStyle = p.kind === 'triple' ? 'rgba(250,204,21,0.22)' : p.kind === 'shield' ? 'rgba(56,189,248,0.22)' : 'rgba(52,211,153,0.22)';
        ctx.fill();
        ctx.strokeStyle = p.kind === 'triple' ? '#FACC15' : p.kind === 'shield' ? '#38BDF8' : '#34D399';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.kind === 'triple' ? '⚡' : p.kind === 'shield' ? '🛡️' : '❤️', 0, 1);
        ctx.restore();
      }

      // Bullets
      for (const b of bullets) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = b.color;
        ctx.fill();
      }

      // Enemies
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
          // Wunderwaffe Boss Mothership
          ctx.beginPath();
          ctx.moveTo(0, e.r);
          ctx.lineTo(-e.r * 1.1, 4);
          ctx.lineTo(-e.r * 0.75, -e.r * 0.7);
          ctx.lineTo(0, -e.r * 0.9);
          ctx.lineTo(e.r * 0.75, -e.r * 0.7);
          ctx.lineTo(e.r * 1.1, 4);
          ctx.closePath();
          ctx.fillStyle = '#4A1D42';
          ctx.fill();
          ctx.strokeStyle = '#FF4F79';
          ctx.lineWidth = 3;
          ctx.stroke();
          // Glowing core
          ctx.beginPath();
          ctx.arc(0, 0, 13 + Math.sin(e.phase * 2) * 2, 0, Math.PI * 2);
          ctx.fillStyle = '#FACC15';
          ctx.fill();
        } else {
          // Enemy fighter (wedge / sine / mini)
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
      if (invulnTimer <= 0 || Math.floor(invulnTimer * 14) % 2 === 0) {
        ctx.save();
        ctx.translate(player.x, player.y);
        // Thruster flame
        ctx.beginPath();
        ctx.moveTo(-5, 14);
        ctx.lineTo(0, 22 + Math.random() * 8);
        ctx.lineTo(5, 14);
        ctx.closePath();
        ctx.fillStyle = '#FACC15';
        ctx.fill();
        // Hull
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
        ctx.strokeStyle = '#FFD1DC';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        // Cockpit
        ctx.beginPath();
        ctx.ellipse(0, -2, 3.5, 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#7DD3FC';
        ctx.fill();
        // Shield ring
        if (shield) {
          ctx.beginPath();
          ctx.arc(0, 0, 23, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Particles
      for (const pt of particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;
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
  }, [finishRun, mode]);

  const startNewGame = () => {
    haptic('medium');
    setPaused(false);
    setScore(0);
    setHp(3);
    setHasShield(false);
    setTripleLeft(0);
    setBossHpPct(null);
    setLastResult(null);
    setMode('playing');
  };

  const rankColor = (rank: number) => {
    if (rank === 1) return 'text-[#FACC15]';
    if (rank === 2) return 'text-[#38BDF8]';
    if (rank === 3) return 'text-[#FB923C]';
    return 'text-[#FF6B8B]';
  };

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
            <div className="flex items-center gap-2 bg-[#1F1A2B]/80 backdrop-blur px-2.5 py-1 rounded-xl border border-[#FF4F79]/35">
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
                  setMode('menu');
                  loadLeaderboard();
                }}
                className="w-8 h-8 rounded-xl bg-[#2E2442]/90 border border-white/15 text-[#FF6B8B] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Boss HP Bar */}
          {bossHpPct !== null && (
            <div className="absolute top-12 left-4 right-4 z-10 pointer-events-none space-y-0.5">
              <div className="text-[10px] font-black uppercase tracking-wider text-center text-[#FF4F79]">
                ⚠️ Вундервафля
              </div>
              <div className="h-2 rounded-full bg-[#2E2442] border border-[#FF4F79]/50 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#FF4F79] to-[#FACC15] transition-all duration-100"
                  style={{ width: `${bossHpPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Game Canvas */}
          <div className="flex-1 w-full h-full touch-none">
            <canvas ref={canvasRef} className="block w-full h-full touch-none" />
          </div>

          {paused && (
            <div className="absolute inset-0 z-20 bg-[#191426]/80 backdrop-blur-xs flex flex-col items-center justify-center gap-3 p-6">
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
        <div className="flex-1 overflow-y-auto px-5 py-6 flex flex-col items-center">
          {/* Logo & Tagline */}
          <img
            src="/astroart/astroart_logo.svg"
            alt="Астроарт"
            className="w-44 h-auto object-contain drop-shadow-[0_0_20px_rgba(255,79,121,0.35)]"
          />
          <p className="text-[11px] font-bold text-[#FF5C77] mt-1.5 text-center">
            Досліджуй, перемагай, отримуй винагороду
          </p>

          {/* Achievement Status Pill */}
          <div className="mt-2.5">
            {meBoard?.achievement_unlocked ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[11px] font-extrabold">
                <Trophy className="w-3.5 h-3.5" />
                Ачівку "Астроарт" отримано!
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FF4F79]/15 border border-[#FF4F79]/35 text-[#FF859D] text-[11px] font-extrabold">
                🎯 Набери {TARGET_ACHIEVEMENT_SCORE} очок для секретної ачівки
              </span>
            )}
          </div>

          {/* Game Over Result Banner */}
          {mode === 'gameover' && lastResult && (
            <div className="w-full max-w-xs mt-3 p-3 rounded-2xl bg-[#2B2042] border border-[#FF4F79]/45 text-center space-y-1">
              <div className="text-xs font-extrabold text-[#FF6B8B] uppercase">Гра завершена</div>
              <div className="text-2xl font-black text-[#FACC15]">{lastResult.score} очок</div>
              {lastResult.isNewRecord && (
                <div className="text-xs font-extrabold text-emerald-300">✨ Новий особистий рекорд!</div>
              )}
              {lastResult.unlockedNow && (
                <div className="text-xs font-extrabold text-[#F3B76B]">🏆 Секретну ачівку "Астроарт" відкрито!</div>
              )}
            </div>
          )}

          {/* Retro Arcade Leaderboard Table (1..10 + Ви.) */}
          <div className="w-full max-w-xs mt-4">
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
              {/* Current user row */}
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
          <div className="w-full max-w-xs mt-5 space-y-2.5">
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
