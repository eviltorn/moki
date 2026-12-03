import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Flame, Pin, Trophy, X } from 'lucide-react';
import { api } from '../api';
import { haptic } from '../telegram';
import type { AchievementItem } from '../types';
import { PROFILE_SKINS } from '../utils/profileSkins';

interface Props {
  onClose: () => void;
}

export function AchievementsModal({ onClose }: Props) {
  const [items, setItems] = useState<AchievementItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [streak, setStreak] = useState(1);
  const [maxStreak, setMaxStreak] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getAchievements()
      .then((res) => {
        if (cancelled) return;
        setItems(res.achievements);
        setStreak(res.visit_streak);
        setMaxStreak(res.max_streak);
        const firstUnlocked = res.achievements.find((a) => a.unlocked) ?? res.achievements[0];
        if (firstUnlocked) setSelectedId(firstUnlocked.id);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Не вдалося завантажити ачівки');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = items.find((a) => a.id === selectedId) ?? items[0] ?? null;
  const unlockedCount = items.filter((a) => a.unlocked).length;
  const pinnedCount = items.filter((a) => a.pinned).length;

  const handleTogglePin = async (item: AchievementItem) => {
    if (!item.unlocked || saving) return;
    haptic('light');
    const currentPinned = items.filter((a) => a.pinned).map((a) => a.id);
    let nextPinned: string[];
    if (item.pinned) {
      nextPinned = currentPinned.filter((id) => id !== item.id);
    } else {
      // Only one active profile skin badge at a time: pinning a new skin replaces any previous skin badge
      const activatesSkin = item.id in PROFILE_SKINS && (item.id !== 'astroart' || item.current >= 3);
      const base = activatesSkin
        ? currentPinned.filter((id) => !(id in PROFILE_SKINS))
        : currentPinned;
      nextPinned = base.length >= 5 ? [...base.slice(1), item.id] : [...base, item.id];
    }

    setSaving(true);
    try {
      const res = await api.updatePinnedBadges(nextPinned);
      if (res.rainbow_unlocked || res.gray_cardinal_unlocked) {
        haptic('heavy');
        const refreshed = await api.getAchievements();
        setItems(refreshed.achievements);
      } else {
        const pinnedSet = new Set(res.pinned_badges);
        setItems((prev) => prev.map((a) => ({ ...a, pinned: pinnedSet.has(a.id) })));
      }
      const toastText = res.rainbow_unlocked
        ? '🌈 Відкрито ачівку "Веселка"!'
        : res.gray_cardinal_unlocked
        ? '👑 Відкрито ачівку "Сірий кардинал"!'
        : undefined;
      window.dispatchEvent(new CustomEvent('moki:achievement-unlocked', { detail: { text: toastText } }));
    } catch {
      // Ignore
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute inset-0 z-50 bg-[#2B243A]/70 backdrop-blur-sm flex items-center justify-center p-3">
      <motion.div
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        className="w-full h-full max-w-[380px] max-h-full bg-[#FBF7F2] text-[#2B243A] rounded-[28px] border border-[#6C53A8]/35 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-4 pt-3.5 pb-1.5 flex items-center justify-between shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EDE6F7] text-[#5B4196] text-[11px] font-extrabold tracking-wider">
            <Trophy className="w-3.5 h-3.5" />
            АЧІВКИ
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#EDE6F7] text-[#5B4196] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Title & progress summary */}
        <div className="px-4 pb-2.5 text-center space-y-0.5 shrink-0">
          <h2 className="text-base font-extrabold leading-tight text-[#2B243A]">
            <span className="text-[#6C53A8]">MOKI</span> - твоя творча спільнота
          </h2>
          <p className="text-[11px] text-[#6F6680]">
            Знайомся, малюй та виконуй завдання!
          </p>
          <div className="flex items-center justify-center gap-3 pt-1 text-xs font-extrabold">
            <span className="text-[#5B4196]">
              Здобуто {unlockedCount} / {items.length}
            </span>
            <span className="text-[#D9822B] inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              {streak} дн. (макс {maxStreak})
            </span>
          </div>
        </div>

        {/* Scrollable 4-column tiles grid with generous top/side padding so ring never clips */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-2 pb-2">
          {loading ? (
            <div className="text-center py-12 text-xs text-[#6F6680]">Завантаження...</div>
          ) : error ? (
            <div className="text-center py-8 text-xs text-rose-500 font-bold">{error}</div>
          ) : (
            <div className="grid grid-cols-4 gap-2 pt-1 pb-2 px-0.5">
              {items.map((item) => {
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      haptic('light');
                      setSelectedId(item.id);
                    }}
                    className={`relative rounded-2xl p-1.5 flex flex-col items-center justify-center gap-1 border transition aspect-square cursor-pointer ${
                      item.unlocked
                        ? 'bg-[#EDE6F7] border-[#6C53A8]/65 text-[#4E3B7D]'
                        : 'bg-white border-[#EAE1D7] text-[#6F6680]'
                    } ${
                      isSelected
                        ? 'ring-2 ring-[#6C53A8] ring-offset-1 ring-offset-transparent scale-[1.03]'
                        : 'hover:border-[#6C53A8]/50'
                    }`}
                  >
                    {item.pinned && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#6C53A8] text-white flex items-center justify-center shadow">
                        <Pin className="w-2.5 h-2.5" />
                      </span>
                    )}
                    {item.secret && !item.unlocked ? (
                      <div
                        aria-label="Секретна ачівка"
                        className="w-8 h-8 shrink-0 rounded-full bg-[#EDE6F7] text-[#6C53A8] flex items-center justify-center font-black text-base opacity-80"
                      >
                        ?
                      </div>
                    ) : (
                      <div
                        aria-label={item.title}
                        className={`w-8 h-8 shrink-0 ${
                          item.unlocked ? 'achieve-icon-unlocked' : 'achieve-icon-locked opacity-60'
                        }`}
                        style={{
                          WebkitMaskImage: `url(${item.icon})`,
                          maskImage: `url(${item.icon})`,
                          WebkitMaskRepeat: 'no-repeat',
                          maskRepeat: 'no-repeat',
                          WebkitMaskPosition: 'center',
                          maskPosition: 'center',
                          WebkitMaskSize: 'contain',
                          maskSize: 'contain',
                        }}
                      />
                    )}
                    <span className="text-[9px] font-extrabold leading-tight text-center line-clamp-2 w-full">
                      {item.secret && !item.unlocked ? '???' : item.title}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Fixed Bottom Selected Achievement Detail Card */}
        {selected && (
          <div className="px-3.5 pb-3.5 pt-2 shrink-0 border-t border-[#EAE1D7]">
            <div className="rounded-2xl bg-white border border-[#EAE1D7] p-3 text-center space-y-1.5">
              <div className="flex items-center justify-center gap-1.5">
                {selected.pinnable !== false && !(selected.secret && !selected.unlocked) && (
                  <img
                    src={selected.badge_icon}
                    alt=""
                    className={`w-5 h-5 object-contain ${selected.unlocked ? '' : 'opacity-60'}`}
                  />
                )}
                <h3 className="text-sm font-extrabold text-[#5B4196]">{selected.title}</h3>
              </div>
              <p className="text-xs text-[#4A415D] leading-snug">{selected.description}</p>

              {selected.unlocked ? (
                <div className="flex items-center justify-center gap-2 pt-0.5 flex-wrap">
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-600">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Здобуто!
                  </span>
                  {selected.pinnable !== false ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleTogglePin(selected)}
                      className={`px-3 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 ${
                        selected.pinned
                          ? 'bg-[#6C53A8] text-white'
                          : 'bg-[#EDE6F7] text-[#4E3B7D] hover:brightness-95'
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                      {selected.pinned ? `У профілі (${pinnedCount}/5)` : `Закріпити (${pinnedCount}/5)`}
                    </button>
                  ) : (
                    <span className="text-[10px] font-bold text-[#6F6680]">
                      (не закріплюється як бейдж)
                    </span>
                  )}
                </div>
              ) : selected.secret ? (
                <div className="text-[11px] font-extrabold text-[#6F6680] pt-0.5">
                  Секретне досягнення
                </div>
              ) : (
                <div className="space-y-1 pt-0.5">
                  <div className="w-full h-1.5 rounded-full bg-[#EDE6F7] overflow-hidden">
                    <div
                      className="h-full bg-[#6C53A8] rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.round((selected.current / Math.max(1, selected.target)) * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="text-[11px] font-extrabold text-[#6F6680]">
                    Прогрес: {selected.current} / {selected.target}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
