import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, X } from 'lucide-react';
import type { BirthdayPerson } from '../types';

interface Props {
  birthdays: BirthdayPerson[];
  currentUserId: number;
  onWish: (userId: number) => Promise<void>;
  onOpenUserProfile: (userId: number) => void;
  onDismiss: () => void;
}

const CONFETTI_COLORS = ['#FF4F79', '#F3B76B', '#6C53A8', '#38BDF8', '#34D399', '#FACC15'];

export function BirthdayBanner({ birthdays, currentUserId, onWish, onOpenUserProfile, onDismiss }: Props) {
  const [index, setIndex] = useState(0);
  const [burst, setBurst] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (index >= birthdays.length) setIndex(0);
  }, [birthdays.length, index]);

  if (birthdays.length === 0) return null;

  const person = birthdays[index % birthdays.length];
  const isMe = person.id === currentUserId;
  const hasMultiple = birthdays.length > 1;

  const handleWishClick = async () => {
    if (person.wished_by_me || busy) return;
    setBusy(true);
    setBurst(true);
    try {
      await onWish(person.id);
      const remainingUnwished = birthdays.findIndex(
        (b) => b.id !== person.id && b.id !== currentUserId && !b.wished_by_me
      );
      window.setTimeout(() => {
        setBurst(false);
        if (remainingUnwished >= 0) {
          setIndex(remainingUnwished);
        } else {
          onDismiss();
        }
      }, 1100);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-3 pt-1.5 pb-0.5 shrink-0 relative z-20">
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#5B3E9E] via-[#7A4DB8] to-[#D94F84] text-white px-2.5 py-1.5 shadow-sm border border-white/15 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onOpenUserProfile(person.id)}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:opacity-90"
        >
          <img
            src={person.avatar_url || '/artlink_logo.svg'}
            alt={person.display_name}
            className="w-7 h-7 rounded-full object-cover border border-[#F3B76B] shrink-0"
            loading="lazy" decoding="async"
          />
          <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-extrabold truncate max-w-[140px]">
              🎂 {isMe ? 'Твій ДН!' : `ДН у ${person.display_name}`}
            </span>
            {person.wishes_count > 0 && (
              <span className="text-[10px] font-bold text-white/85 shrink-0">
                🎉 {person.wishes_count}
              </span>
            )}
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {!isMe && (
            <button
              type="button"
              disabled={person.wished_by_me || busy}
              onClick={handleWishClick}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition cursor-pointer ${
                person.wished_by_me
                  ? 'bg-white/20 text-white/90 cursor-default'
                  : 'bg-[#F3B76B] hover:brightness-105 text-[#2B243A] active:scale-95'
              }`}
            >
              {person.wished_by_me ? '🎉 Є!' : '🎉 Привітати'}
            </button>
          )}

          {hasMultiple && (
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % birthdays.length)}
              title="Наступний іменинник"
              className="h-7 px-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[10px] font-extrabold inline-flex items-center gap-0.5 cursor-pointer transition"
            >
              <span>
                {(index % birthdays.length) + 1}/{birthdays.length}
              </span>
              <ChevronRight className="w-3 h-3" />
            </button>
          )}

          <button
            type="button"
            onClick={onDismiss}
            title="Сховати на сьогодні"
            aria-label="Сховати"
            className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mini confetti burst on wish */}
        <AnimatePresence>
          {burst && (
            <div className="pointer-events-none absolute inset-0 overflow-visible">
              {Array.from({ length: 14 }).map((_, idx) => {
                const angle = (idx / 14) * Math.PI * 2;
                const dist = 32 + (idx % 3) * 14;
                return (
                  <motion.span
                    key={idx}
                    initial={{ opacity: 1, x: '75%', y: '50%', scale: 0.6, rotate: 0 }}
                    animate={{
                      opacity: 0,
                      x: `calc(75% + ${Math.cos(angle) * dist}px)`,
                      y: `calc(50% + ${Math.sin(angle) * dist - 10}px)`,
                      scale: 1.1,
                      rotate: idx % 2 === 0 ? 180 : -180,
                    }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.75, ease: 'easeOut' }}
                    style={{ backgroundColor: CONFETTI_COLORS[idx % CONFETTI_COLORS.length] }}
                    className="absolute w-1.5 h-1.5 rounded-xs"
                  />
                );
              })}
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
