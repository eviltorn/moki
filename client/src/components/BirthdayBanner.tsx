import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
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
  const [burstForId, setBurstForId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  if (birthdays.length === 0) return null;

  const handleWishClick = async (person: BirthdayPerson) => {
    if (person.wished_by_me || busyId === person.id) return;
    setBusyId(person.id);
    setBurstForId(person.id);
    try {
      await onWish(person.id);
    } finally {
      setBusyId(null);
      window.setTimeout(() => setBurstForId((cur) => (cur === person.id ? null : cur)), 950);
    }
  };

  return (
    <div className="px-3 pt-2 pb-1 shrink-0 relative z-20">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#5B3E9E] via-[#7A4DB8] to-[#D94F84] text-white px-3 py-2.5 shadow-md border border-white/15 space-y-2">
        <button
          type="button"
          onClick={onDismiss}
          title="Сховати на сьогодні"
          className="absolute top-1.5 right-1.5 p-1 rounded-full bg-white/15 hover:bg-white/25 text-white/90 cursor-pointer transition"
        >
          <X className="w-3.5 h-3.5" />
        </button>

        {birthdays.map((person) => {
          const isMe = person.id === currentUserId;
          return (
            <div key={person.id} className="flex items-center justify-between gap-2 pr-5 relative">
              <button
                type="button"
                onClick={() => onOpenUserProfile(person.id)}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:opacity-90"
              >
                <div className="relative shrink-0">
                  <img
                    src={person.avatar_url || '/artlink_logo.svg'}
                    alt={person.display_name}
                    className="w-9 h-9 rounded-full object-cover border-2 border-[#F3B76B]"
                  />
                  <span className="absolute -bottom-1 -right-1 text-xs leading-none">🎂</span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">
                    {isMe ? 'Сьогодні твій День народження!' : `Сьогодні ДН у ${person.display_name}!`}
                  </div>
                  <div className="text-[10px] text-white/85 font-semibold">
                    {person.wishes_count > 0
                      ? `🎉 Вже ${person.wishes_count} привітань від спільноти`
                      : 'Подаруй частинку святкового вайбу'}
                  </div>
                </div>
              </button>

              {!isMe && (
                <button
                  type="button"
                  disabled={person.wished_by_me || busyId === person.id}
                  onClick={() => handleWishClick(person)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold shrink-0 transition cursor-pointer ${
                    person.wished_by_me
                      ? 'bg-white/20 text-white/90 cursor-default'
                      : 'bg-[#F3B76B] hover:brightness-105 text-[#2B243A] shadow-sm active:scale-95'
                  }`}
                >
                  {person.wished_by_me ? '🎉 Привітано' : '🎉 Привітати'}
                </button>
              )}

              {/* Mini confetti burst on wish */}
              <AnimatePresence>
                {burstForId === person.id && (
                  <div className="pointer-events-none absolute inset-0 overflow-visible">
                    {Array.from({ length: 16 }).map((_, idx) => {
                      const angle = (idx / 16) * Math.PI * 2;
                      const dist = 36 + (idx % 3) * 18;
                      return (
                        <motion.span
                          key={idx}
                          initial={{ opacity: 1, x: '80%', y: '50%', scale: 0.6, rotate: 0 }}
                          animate={{
                            opacity: 0,
                            x: `calc(80% + ${Math.cos(angle) * dist}px)`,
                            y: `calc(50% + ${Math.sin(angle) * dist - 12}px)`,
                            scale: 1.15,
                            rotate: idx % 2 === 0 ? 180 : -180,
                          }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.75, ease: 'easeOut' }}
                          style={{ backgroundColor: CONFETTI_COLORS[idx % CONFETTI_COLORS.length] }}
                          className="absolute w-2 h-2 rounded-xs"
                        />
                      );
                    })}
                  </div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </div>
  );
}
