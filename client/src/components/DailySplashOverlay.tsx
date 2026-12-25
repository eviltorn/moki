import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { api } from '../api';
import { openExternalLink, openTelegramChat } from '../telegram';

const STORAGE_KEY = 'moki_splash_date';
const DISPLAY_MS = 9000;

const GREETINGS = [
  'Привіт! Раді бачити тебе в Мокі',
  'З поверненням! Що сьогодні малюємо?',
  'Привіт! Гарного і натхненного дня',
  'Хей! Заходь, спільнота на зв\'язку',
  'Привіт! Нехай сьогодні все вийде',
];

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DailySplashOverlay() {
  const [art, setArt] = useState<{ url: string; author: string } | null>(null);
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
  const [fading, setFading] = useState(false);
  const timerRef = useRef<number | null>(null);
  const fadeRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (fadeRef.current !== null) {
      window.clearTimeout(fadeRef.current);
      fadeRef.current = null;
    }
  };

  const dismiss = () => {
    clearTimers();
    setFading(true);
    fadeRef.current = window.setTimeout(() => {
      setArt(null);
    }, 220);
  };

  useEffect(() => {
    const today = getTodayKey();
    try {
      if (localStorage.getItem(STORAGE_KEY) === today) return;
    } catch {
      // Ignore storage access errors
    }

    let cancelled = false;
    api
      .getOnboardingArts()
      .then((res) => {
        if (cancelled || !res.items || res.items.length === 0) return;
        const picked = res.items[Math.floor(Math.random() * res.items.length)];
        try {
          localStorage.setItem(STORAGE_KEY, today);
        } catch {
          // Ignore storage write errors
        }
        setArt({ url: picked.url, author: (picked.author || 'EvilTorn').trim() });
        timerRef.current = window.setTimeout(() => {
          dismiss();
        }, DISPLAY_MS);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      clearTimers();
    };
  }, []);

  if (!art) return null;

  const rawAuthor = art.author;
  const isUrl = /^https?:\/\//i.test(rawAuthor);
  const tgMatch = !isUrl ? rawAuthor.match(/^@?([a-zA-Z0-9_]{4,32})$/) : null;
  const displayAuthor = isUrl ? rawAuthor : rawAuthor.startsWith('@') ? rawAuthor : `@${rawAuthor}`;
  const isClickable = Boolean(isUrl || tgMatch);

  const handleAuthorClick = (e: React.MouseEvent) => {
    if (!isClickable) return;
    e.stopPropagation();
    if (isUrl) {
      openExternalLink(rawAuthor);
    } else if (tgMatch) {
      openTelegramChat(tgMatch[1]);
    }
    dismiss();
  };

  return (
    <div
      onClick={dismiss}
      role="button"
      tabIndex={0}
      aria-label="Закрити вітальний арт"
      className={`absolute inset-0 z-[95] bg-[#221B31] text-white flex flex-col items-center justify-between px-6 py-10 select-none cursor-pointer transition-opacity duration-200 ${
        fading ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center gap-2">
        <img
          src="/moki_logo_big.svg"
          alt="MOKI"
          className="h-10 object-contain opacity-90"
        />
        <p className="text-sm font-bold text-[#FBF7F2]/90 text-center">
          {greeting}
        </p>
      </div>

      <div className="flex flex-col items-center justify-center min-h-0 my-auto py-4 max-w-full">
        <motion.img
          src={art.url}
          alt={`Арт на обкладинці: ${displayAuthor}`}
          decoding="async"
          animate={{ y: [0, -8, 0] }}
          transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
          className="max-h-[54vh] w-auto max-w-full object-contain rounded-2xl will-change-transform"
        />
        <div className="mt-4 text-xs font-bold text-[#F7E3D4]/85 text-center">
          Арт на обкладинці:{' '}
          {isClickable ? (
            <button
              type="button"
              onClick={handleAuthorClick}
              className="underline decoration-white/40 underline-offset-2 text-[#FF8FA8] hover:text-white cursor-pointer"
            >
              {displayAuthor}
            </button>
          ) : (
            <span className="text-white">{displayAuthor}</span>
          )}
        </div>
      </div>

      <div className="mb-2 px-4 py-2 rounded-full bg-white/12 border border-white/15 text-xs font-bold text-[#FBF7F2]/90">
        Торкнись будь-де, щоб пропустити
      </div>
    </div>
  );
}
