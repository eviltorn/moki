import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../api';

interface Props {
  poniesCaught: number;
  lastPonyCaughtAt?: string;
  disabled: boolean;
  onCaught: (caught: number, lastCaughtAt: string, unlocked: boolean) => void;
}

interface PonySpot {
  id: number;
  style: React.CSSProperties;
  flip: boolean;
  rotate: number;
}

const TARGET_PONIES = 9;
const COOLDOWN_MS = 3 * 60 * 60 * 1000; // 3 hours between catches

const HIDING_SPOTS: PonySpot[] = [
  { id: 0, style: { bottom: '76px', right: '10px' }, flip: false, rotate: -4 },
  { id: 1, style: { bottom: '76px', left: '10px' }, flip: true, rotate: 4 },
  { id: 2, style: { top: '42%', right: '6px' }, flip: false, rotate: -10 },
  { id: 3, style: { top: '52%', left: '6px' }, flip: true, rotate: 10 },
  { id: 4, style: { top: '78px', right: '12px' }, flip: false, rotate: -6 },
  { id: 5, style: { top: '86px', left: '12px' }, flip: true, rotate: 6 },
  { id: 6, style: { bottom: '170px', right: '8px' }, flip: false, rotate: -8 },
  { id: 7, style: { bottom: '190px', left: '8px' }, flip: true, rotate: 8 },
];

export function GhostPonyOverlay({ poniesCaught, lastPonyCaughtAt, disabled, onCaught }: Props) {
  const [visibleSpot, setVisibleSpot] = useState<PonySpot | null>(null);
  const [catching, setCatching] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const spawnTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (spawnTimerRef.current !== null) {
      window.clearTimeout(spawnTimerRef.current);
      spawnTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => {
    clearTimers();

    if (disabled || poniesCaught >= TARGET_PONIES) {
      setVisibleSpot(null);
      return;
    }

    const scheduleNextSpawn = (extraDelayMs?: number) => {
      clearTimers();
      const lastTs = lastPonyCaughtAt ? Date.parse(lastPonyCaughtAt) : NaN;
      const remainingCooldown = Number.isFinite(lastTs)
        ? Math.max(0, lastTs + COOLDOWN_MS - Date.now())
        : 0;

      // Random natural delay so the pony surprises the user while browsing
      const randomDelay = extraDelayMs ?? (20_000 + Math.floor(Math.random() * 55_000));
      const delay = remainingCooldown + randomDelay;

      // Cap single setTimeout to 24h to avoid browser 32-bit overflow
      spawnTimerRef.current = window.setTimeout(() => {
        const spot = HIDING_SPOTS[Math.floor(Math.random() * HIDING_SPOTS.length)];
        setVisibleSpot(spot);

        // If user doesn't tap within 30s, pony vanishes softly and retries later
        hideTimerRef.current = window.setTimeout(() => {
          setVisibleSpot(null);
          scheduleNextSpawn(60_000 + Math.floor(Math.random() * 90_000));
        }, 30_000);
      }, Math.min(delay, 24 * 60 * 60 * 1000));
    };

    scheduleNextSpawn();

    return () => {
      clearTimers();
    };
  }, [disabled, poniesCaught, lastPonyCaughtAt]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleTapPony = async () => {
    if (catching || !visibleSpot) return;
    setCatching(true);
    clearTimers();
    setVisibleSpot(null);

    try {
      const res = await api.catchPony();
      if (res.ok) {
        onCaught(res.caught, res.last_pony_caught_at, res.unlocked);
        const msg = res.unlocked
          ? 'Усіх 9 примарних поні спіймано! Отримано ачівку та бадж!'
          : `Примарного поні спіймано! (${res.caught}/${res.target})`;
        setToast(msg);
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
      }
    } catch {
      // Silently ignore transient network error
    } finally {
      setCatching(false);
    }
  };

  return (
    <>
      <AnimatePresence>
        {visibleSpot && !disabled && (
          <motion.button
            key={`ghost-pony-${visibleSpot.id}`}
            type="button"
            onClick={handleTapPony}
            aria-label="Спіймати примарного поні"
            style={visibleSpot.style}
            initial={{ opacity: 0, scale: 0.5, y: 10 }}
            animate={{
              opacity: 0.92,
              scale: 1,
              y: [0, -5, 0],
            }}
            exit={{ opacity: 0, scale: 1.4, y: -18 }}
            transition={{
              opacity: { duration: 0.45 },
              scale: { duration: 0.35 },
              y: { duration: 2.6, repeat: Infinity, ease: 'easeInOut' },
            }}
            className="absolute z-[75] w-12 h-12 flex items-center justify-center cursor-pointer select-none focus:outline-none active:scale-110"
          >
            <img
              src="/badges/badge_pony.svg"
              alt="Примарний поні"
              draggable={false}
              style={{
                transform: `${visibleSpot.flip ? 'scaleX(-1)' : ''} rotate(${visibleSpot.rotate}deg)`,
                filter: 'drop-shadow(0 3px 8px rgba(150, 60, 134, 0.45))',
              }}
              className="w-11 h-11 object-contain pointer-events-none"
              loading="lazy" decoding="async"
            />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.95 }}
            className="absolute top-4 left-1/2 -translate-x-1/2 z-[90] max-w-[90%] px-3.5 py-2 rounded-2xl bg-[#2B243A]/95 text-white text-xs font-extrabold shadow-xl border border-[#E35BCB]/40 flex items-center gap-2"
          >
            <img src="/badges/badge_pony.svg" alt="" className="w-5 h-5 object-contain shrink-0" loading="lazy" decoding="async" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
